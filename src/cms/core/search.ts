import { and, eq, sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { CollectionConfig, FieldConfig, RichTextDocument, SearchableConfig } from "./define";
import { getLabelField, getTranslatableFieldNames } from "./define";
import { executeSql, isPostgres, selectSql } from "./dialect";
import { resolveDocumentRoute, withPublishedValues } from "./document-route";
import { getDb } from "./runtime";
import { getSchema } from "./schema";
import { escapeHtml, richTextToPlainText } from "./values";

// Control-character delimiters for FTS5's snippet() — impossible in real content,
// so escapeHtml + split/join produces safe HTML with <mark>…</mark> around matches.
const MARK_OPEN = "M";
const MARK_CLOSE = "E";

export type SearchResult = {
  collection: string;
  docId: string;
  locale: string | null;
  title: string;
  url: string;
  snippet: string;
  publishedAt: string | null;
  rank: number;
};

export type SearchSort = "relevance" | "title" | "date";

export type SearchOptions = {
  locale?: string;
  collections?: string[];
  docIds?: string[];
  sort?: SearchSort;
  limit?: number;
};

const DEFAULT_SEARCHABLE_TYPES = new Set(["text", "slug", "richText", "content", "blocks", "array"]);

let schemaReady = false;

export const resetSearchSchemaCache = () => {
  schemaReady = false;
};

export const ensureSearchSchema = async (): Promise<void> => {
  if (schemaReady) return;
  const db = await getDb();
  if (isPostgres()) {
    await ensurePostgresSearchSchema(db);
    schemaReady = true;
    return;
  }

  // Schema migration: if the existing table was created with an older column set
  // or tokenizer, drop it so we can recreate. Rows are rebuilt on the next
  // indexDocument / reindex.
  const existing = (await db.all(
    sql`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'cms_search_index'`,
  )) as Array<{ sql: string }>;
  const existingSql = existing.length > 0 ? String(existing[0].sql) : "";
  const schemaUpToDate = existingSql.includes("published_at") && existingSql.includes("trigram");
  if (existing.length > 0 && !schemaUpToDate) {
    console.log("[search] FTS5 schema outdated, rebuilding table (run pnpm cms:reindex to repopulate)");
    await db.run(sql`DROP TABLE cms_search_index`);
  }

  // Trigram tokenizer indexes every 3-char slice, so MATCH matches substrings
  // of tokens (handles compound words) and overlapping trigrams give partial
  // scores for typos.
  await db.run(
    sql`CREATE VIRTUAL TABLE IF NOT EXISTS cms_search_index USING fts5(
      title,
      body,
      collection UNINDEXED,
      doc_id UNINDEXED,
      locale UNINDEXED,
      url UNINDEXED,
      status UNINDEXED,
      published_at UNINDEXED,
      tokenize = 'trigram'
    )`,
  );
  schemaReady = true;
};

// A plain table: Postgres has no FTS5. `content` is what queries match, lowercased once on write.
// pg_trgm, when the server has it, indexes it for the substring LIKEs; without it they scan.
const ensurePostgresSearchSchema = async (db: any) => {
  await db.transaction(async (tx: any) => {
    // Concurrent CREATE ... IF NOT EXISTS can still collide in Postgres' catalog.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('kide:search-index'))`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS cms_search_index (
      title text NOT NULL,
      body text NOT NULL,
      collection text NOT NULL,
      doc_id text NOT NULL,
      locale text NOT NULL DEFAULT '',
      url text NOT NULL,
      status text NOT NULL,
      published_at text NOT NULL DEFAULT '',
      content text GENERATED ALWAYS AS (lower(title || ' ' || body)) STORED
    )`);
    await tx.execute(sql`CREATE INDEX IF NOT EXISTS cms_search_index_doc_idx ON cms_search_index (collection, doc_id)`);
  });
  try {
    // Its own transaction: a server without pg_trgm aborts it, and the table above must survive that.
    await db.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('kide:search-index'))`);
      const [trgm] = await selectSql<{ installed: boolean }>(
        tx,
        sql`SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') AS installed`,
      );
      if (!trgm?.installed) await tx.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
      await tx.execute(
        sql`CREATE INDEX IF NOT EXISTS cms_search_index_content_idx ON cms_search_index USING gin (content gin_trgm_ops)`,
      );
    });
  } catch (error) {
    const cause = error instanceof Error ? ((error.cause as Error | undefined) ?? error) : error;
    console.warn(
      "[search] pg_trgm is not available, so search scans the index table:",
      cause instanceof Error ? cause.message : cause,
    );
  }
};

const isJsonField = (field: FieldConfig) =>
  field.type === "richText" ||
  field.type === "content" ||
  field.type === "array" ||
  field.type === "json" ||
  field.type === "blocks" ||
  (field.type === "relation" && field.hasMany);

const parseJsonFields = (collection: CollectionConfig, row: Record<string, unknown>) => {
  const out: Record<string, unknown> = { ...row };
  for (const [name, field] of Object.entries(collection.fields)) {
    if (isJsonField(field) && typeof out[name] === "string") {
      try {
        out[name] = JSON.parse(out[name] as string);
      } catch {
        // leave as-is
      }
    }
  }
  return out;
};

const extractStrings = (value: unknown): string => {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(extractStrings).filter(Boolean).join(" ");
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key !== "type")
      .map(([, v]) => extractStrings(v))
      .filter(Boolean)
      .join(" ");
  }
  return "";
};

const flattenField = (field: FieldConfig, value: unknown): string => {
  if (value == null) return "";
  if (field.type === "richText") {
    try {
      return richTextToPlainText(value as RichTextDocument);
    } catch {
      return "";
    }
  }
  if (field.type === "content" || field.type === "blocks" || field.type === "array") {
    return extractStrings(value);
  }
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
};

export const isCollectionSearchable = (collection: CollectionConfig): boolean => !!collection.searchable;

const resolveSearchableFieldNames = (collection: CollectionConfig): string[] => {
  const cfg: SearchableConfig | undefined = collection.searchable;
  if (!cfg) return [];
  if (cfg === true) {
    return Object.entries(collection.fields)
      .filter(([, field]) => DEFAULT_SEARCHABLE_TYPES.has(field.type))
      .map(([name]) => name);
  }
  return cfg.fields;
};

// The newest run per document. An older one that is still reading gives up instead of writing outdated rows.
const latestRuns = new Map<string, symbol>();

const startRun = (collectionSlug: string, docId: string) => {
  const key = `${collectionSlug}:${docId}`;
  const run = Symbol(key);
  latestRuns.set(key, run);
  const isLatest = () => latestRuns.get(key) === run;
  return { isLatest, end: () => void (isLatest() && latestRuns.delete(key)) };
};

/**
 * Re-indexes a single document across all supported locales: replaces its rows with fresh ones
 * for each locale where the document is published. Idempotent, also when runs overlap.
 * Errors are logged but never thrown — search must never break a write.
 */
export const indexDocument = async (
  collection: CollectionConfig,
  docId: string,
  locales: string[],
  defaultLocale?: string | null,
  visited: Set<string> = new Set(),
): Promise<void> => {
  if (!isCollectionSearchable(collection)) return;
  visited.add(docId);
  const run = startRun(collection.slug, docId);
  try {
    await ensureSearchSchema();
    const db = await getDb();
    const before = collection.parentField ? await indexedUrls(db, collection, docId) : "";
    await writeDocument(db, collection, docId, locales, defaultLocale, run.isLatest);
    // The paths of the pages below contain this one's slug.
    if (collection.parentField && before !== (await indexedUrls(db, collection, docId))) {
      await reindexChildren(collection, docId, locales, defaultLocale, visited);
    }
  } catch (error) {
    console.warn("[search] failed to index", collection.slug, docId, error);
  } finally {
    run.end();
  }
};

const indexedUrls = async (db: any, collection: CollectionConfig, docId: string): Promise<string> => {
  const rows = await selectSql<{ locale: string; url: string }>(
    db,
    sql`SELECT locale, url FROM cms_search_index WHERE collection = ${collection.slug} AND doc_id = ${docId} ORDER BY locale`,
  );
  return JSON.stringify(rows.map((row) => [row.locale, row.url]));
};

/** Re-indexes the pages below a document whose own path changed or that was deleted. */
export const reindexChildren = async (
  collection: CollectionConfig,
  parentId: string,
  locales: string[],
  defaultLocale?: string | null,
  visited: Set<string> = new Set([parentId]),
): Promise<void> => {
  const main = (getSchema().cmsTables[collection.slug] as { main: any } | undefined)?.main;
  if (!main || !collection.parentField) return;
  try {
    const db = await getDb();
    const rows = await db.select({ id: main._id }).from(main).where(eq(main[collection.parentField], parentId));
    for (const { id } of rows) {
      if (!visited.has(String(id))) await indexDocument(collection, String(id), locales, defaultLocale, visited);
    }
  } catch (error) {
    console.warn("[search] failed to index the pages below", collection.slug, parentId, error);
  }
};

const ftsIndex = sqliteTable("cms_search_index", {
  title: text().notNull(),
  body: text().notNull(),
  collection: text().notNull(),
  docId: text("doc_id").notNull(),
  locale: text().notNull(),
  url: text().notNull(),
  status: text().notNull(),
  publishedAt: text("published_at").notNull(),
});

type IndexRow = typeof ftsIndex.$inferInsert;

const writeDocument = async (
  db: any,
  collection: CollectionConfig,
  docId: string,
  locales: string[],
  defaultLocale: string | null | undefined,
  isLatest: () => boolean,
): Promise<void> => {
  if (isPostgres()) {
    // Other server processes index too; the lock keeps their delete-then-insert from interleaving with this one.
    await db.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`kide:search:${collection.slug}:${docId}`}))`);
      const rows = await buildRows(tx, collection, docId, locales, defaultLocale);
      if (!isLatest()) return;
      await tx.execute(sql`DELETE FROM cms_search_index WHERE collection = ${collection.slug} AND doc_id = ${docId}`);
      for (const row of rows) {
        await tx.execute(sql`INSERT INTO cms_search_index (title, body, collection, doc_id, locale, url, status, published_at)
          VALUES (${row.title}, ${row.body}, ${row.collection}, ${row.docId}, ${row.locale}, ${row.url}, ${row.status}, ${row.publishedAt})`);
      }
    });
    return;
  }

  const rows = await buildRows(db, collection, docId, locales, defaultLocale);
  if (!isLatest()) return;
  const statements = [
    db.delete(ftsIndex).where(and(eq(ftsIndex.collection, collection.slug), eq(ftsIndex.docId, docId))),
    ...rows.map((row) => db.insert(ftsIndex).values(row)),
  ];
  // One step, so another run can't get in between: a batch on D1. better-sqlite3 executes inside run(),
  // so don't await between the statements.
  if (typeof db.batch === "function") await db.batch(statements);
  else await Promise.all(statements.map((statement) => statement.run()));
};

const buildRows = async (
  db: any,
  collection: CollectionConfig,
  docId: string,
  locales: string[],
  defaultLocale?: string | null,
): Promise<IndexRow[]> => {
  const schema = getSchema();
  const tables = schema.cmsTables[collection.slug] as
    | {
        main: any;
        translations?: any;
      }
    | undefined;
  if (!tables) return [];

  const rows = await db.select().from(tables.main).where(eq(tables.main._id, docId)).limit(1);
  if (rows.length === 0) return [];
  const base = parseJsonFields(collection, withPublishedValues(rows[0] as Record<string, unknown>));

  // Published-only — if the collection supports drafts and this doc isn't published, skip.
  if (collection.drafts && base._status !== "published") return [];

  const translatableFields = getTranslatableFieldNames(collection);
  const hasTranslations = !!tables.translations && translatableFields.length > 0;
  const localesToIndex: Array<string | null> = hasTranslations && locales.length > 0 ? [...locales] : [null];

  const searchableFieldNames = resolveSearchableFieldNames(collection);
  const labelField = getLabelField(collection);
  const indexRows: IndexRow[] = [];

  for (const locale of localesToIndex) {
    const doc: Record<string, unknown> = { ...base };
    if (locale && hasTranslations) {
      const trRows = await db
        .select()
        .from(tables.translations)
        .where(and(eq(tables.translations._entityId, docId), eq(tables.translations._languageCode, locale)))
        .limit(1);
      if (trRows.length > 0 && !(collection.drafts && trRows[0]._status !== "published")) {
        const translation = parseJsonFields(collection, withPublishedValues(trRows[0] as Record<string, unknown>));
        for (const fieldName of translatableFields) {
          if (translation[fieldName] !== undefined && translation[fieldName] !== null) {
            doc[fieldName] = translation[fieldName];
          }
        }
      }
    }

    const title = String(doc[labelField] ?? doc.slug ?? docId);
    const bodyParts = searchableFieldNames
      .map((name) => {
        const field = collection.fields[name];
        if (!field) return "";
        return flattenField(field, doc[name]);
      })
      .map((chunk) => chunk.trim())
      .filter(Boolean);
    const body = bodyParts.join("\n\n");
    const url = await resolveDocumentRoute(collection, doc, { locale, defaultLocale, db });
    const publishedAt = String(doc._publishedAt ?? doc._createdAt ?? "");

    indexRows.push({
      title,
      body,
      collection: collection.slug,
      docId,
      locale: locale ?? "",
      url,
      status: "published",
      publishedAt,
    });
  }
  return indexRows;
};

export const removeDocument = async (collectionSlug: string, docId: string): Promise<void> => {
  const run = startRun(collectionSlug, docId);
  try {
    await ensureSearchSchema();
    const db = await getDb();
    await executeSql(db, sql`DELETE FROM cms_search_index WHERE collection = ${collectionSlug} AND doc_id = ${docId}`);
  } catch (error) {
    console.warn("[search] failed to remove", collectionSlug, docId, error);
  } finally {
    run.end();
  }
};

const termToTrigrams = (term: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i <= term.length - 3; i++) out.push(term.slice(i, i + 3));
  return out;
};

/**
 * Build an FTS5 query for the trigram tokenizer. Each term expands to
 * `("term" OR "tri" OR "rig" OR …)` — matching either the literal substring
 * or any of its overlapping trigrams. The trigram OR is what catches typos
 * (most edits leave most trigrams intact); the JS fuzzy re-rank then puts
 * the best-matching row on top. Terms shorter than 3 chars are dropped
 * because the trigram tokenizer cannot index them.
 */
const toFtsQuery = (raw: string): string => {
  const terms = raw
    .replace(/["'()]/g, " ")
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 3);
  if (terms.length === 0) return "";

  return (
    terms
      .map((term) => {
        const parts = [`"${term}"`, ...termToTrigrams(term).map((t) => `"${t}"`)];
        return `(${parts.join(" OR ")})`;
      })
      // FTS5 has no implicit AND between parenthesized groups.
      .join(" AND ")
  );
};

/**
 * Classic two-row Levenshtein — cheap for short strings, O(|a|·|b|) time.
 * Used for fuzzy re-ranking after trigram match.
 */
const levenshtein = (a: string, b: string): number => {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
};

/**
 * Max absolute edit distance we accept before declaring a term to have no
 * real match. Tight for short terms so noise like "kissa" ↔ "heissan"
 * (distance 2-3) gets filtered, looser for longer terms where 2 edits is
 * still a plausible typo.
 */
const distanceCap = (termLength: number) => (termLength <= 5 ? 1 : 2);

/**
 * Best edit distance between `term` and the most relevant substring of
 * `word`. Candidate substrings are anchored to positions where any trigram
 * of the query term actually appears in the word — this is what lets
 * "kieko" match inside "jääkiekko" (the trigram "kie" pins the window to
 * position 3, so we compare "kiekk" / "kiekko" to "kieko" and find dist 1)
 * while still rejecting "kissa" in "heissan" (no query trigram anchors to
 * a substring that's close enough).
 */
const bestDistance = (term: string, word: string): number => {
  if (word === term) return 0;
  if (word.includes(term)) return 0;
  let best = levenshtein(term, word);
  if (best === 0 || word.length <= term.length) return best;

  const trigrams = termToTrigrams(term);
  if (trigrams.length === 0) return best;

  const anchors = new Set<number>();
  for (const tri of trigrams) {
    for (let i = word.indexOf(tri); i !== -1; i = word.indexOf(tri, i + 1)) {
      anchors.add(i);
    }
  }

  for (const pos of anchors) {
    for (const len of [term.length, term.length + 1]) {
      if (pos + len > word.length) continue;
      const d = levenshtein(term, word.substring(pos, pos + len));
      if (d < best) best = d;
      if (best === 0) return 0;
    }
  }
  return best;
};

/**
 * Score a doc against the query: for each ≥3-char query term, find the best
 * matching word in the doc. Returns null if any term has no match within
 * its `distanceCap`, meaning the doc is not a real hit and should be dropped.
 * Otherwise returns a summed-distance score where lower is better (0 = all
 * terms substring-matched in the doc).
 */
const fuzzyScore = (queryTerms: string[], docText: string): number | null => {
  if (queryTerms.length === 0) return 0;
  const words = docText
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (words.length === 0) return null;

  let total = 0;
  for (const term of queryTerms) {
    const cap = distanceCap(term.length);
    let best = Infinity;
    for (const word of words) {
      const d = bestDistance(term, word);
      if (d < best) best = d;
      if (best === 0) break;
    }
    if (best > cap) return null;
    total += best;
  }
  return total;
};

type SearchRow = {
  collection: string;
  docId: string;
  locale: string;
  title: string;
  url: string;
  publishedAt: string;
  snippet: string;
  rank: number;
  /** The whole indexed text: the fuzzy gate needs every term of a multi-word query, not just the snippet's. */
  scoringText: string;
};

const searchTerms = (query: string) =>
  query
    .toLowerCase()
    .replace(/["'()]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

const filterConditions = (options: SearchOptions) => {
  const conditions: Array<ReturnType<typeof sql>> = [];
  if (options.locale) {
    conditions.push(sql`locale = ${options.locale}`);
  }
  if (options.collections && options.collections.length > 0) {
    const values = options.collections.map((slug) => sql`${slug}`);
    conditions.push(sql`collection IN (${sql.join(values, sql`, `)})`);
  }
  if (options.docIds && options.docIds.length > 0) {
    const values = options.docIds.map((id) => sql`${id}`);
    conditions.push(sql`doc_id IN (${sql.join(values, sql`, `)})`);
  }
  return conditions;
};

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/** ~12 words around the first match, matches wrapped in the snippet markers like FTS5's snippet(). */
export const postgresSnippet = (body: string, terms: string[]): string => {
  const words = body.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const needles = [...terms, ...terms.flatMap(termToTrigrams)];
  const hit = words.findIndex((word) => needles.some((needle) => word.toLowerCase().includes(needle)));
  const start = hit <= 3 ? 0 : hit - 3;
  const window = words.slice(start, start + 12);
  const marked = window.map((word) => {
    const lower = word.toLowerCase();
    const term = terms.find((candidate) => lower.includes(candidate));
    if (!term) return word;
    const at = lower.indexOf(term);
    return `${word.slice(0, at)}${MARK_OPEN}${word.slice(at, at + term.length)}${MARK_CLOSE}${word.slice(at + term.length)}`;
  });
  return `${start > 0 ? "…" : ""}${marked.join(" ")}${start + 12 < words.length ? "…" : ""}`;
};

// The FTS5 query's shape in LIKEs: every term must match, as itself or any of its trigrams.
// More matching trigrams, and the term in the title, rank higher; rank is negated like bm25.
const postgresRows = async (db: any, terms: string[], options: SearchOptions, limit: number) => {
  const pattern = (needle: string) => `%${escapeLike(needle)}%`;
  const matches = (needle: string) => sql`content LIKE ${pattern(needle)}`;
  const conditions = [
    ...terms.map((term) => sql`(${sql.join([term, ...termToTrigrams(term)].map(matches), sql` OR `)})`),
    ...filterConditions(options),
  ];
  const score = sql.join(
    terms.flatMap((term) => [
      sql`CASE WHEN lower(title) LIKE ${pattern(term)} THEN 4 ELSE 0 END`,
      sql`CASE WHEN content LIKE ${pattern(term)} THEN 2 ELSE 0 END`,
      ...termToTrigrams(term).map((trigram) => sql`CASE WHEN content LIKE ${pattern(trigram)} THEN 1 ELSE 0 END`),
    ]),
    sql` + `,
  );
  const orderBy =
    options.sort === "title"
      ? sql`lower(title) ASC`
      : options.sort === "date"
        ? sql`CASE WHEN published_at = '' THEN 1 ELSE 0 END, published_at DESC`
        : sql`rank ASC`;
  const rows = await selectSql<SearchRow & { body: string }>(
    db,
    sql`SELECT collection, doc_id AS "docId", locale, title, url, published_at AS "publishedAt", body,
      -(${score}) AS rank
    FROM cms_search_index
    WHERE ${sql.join(conditions, sql` AND `)}
    ORDER BY ${orderBy}
    LIMIT ${limit}`,
  );
  return rows.map(({ body, ...row }) => ({
    ...row,
    rank: Number(row.rank),
    snippet: postgresSnippet(body, terms),
    scoringText: `${row.title} ${body}`,
  }));
};

export const search = async (query: string, options: SearchOptions = {}): Promise<SearchResult[]> => {
  const fts = toFtsQuery(query);
  if (!fts) return [];
  await ensureSearchSchema();
  const db = await getDb();

  const limit = Math.min(Math.max(options.limit ?? 20, 1), 200);
  const rows = isPostgres()
    ? await postgresRows(db, searchTerms(query), options, limit)
    : await sqliteRows(db, fts, options, limit);
  return rankResults(query, rows, options);
};

const sqliteRows = async (db: any, fts: string, options: SearchOptions, limit: number): Promise<SearchRow[]> => {
  const conditions = [sql`cms_search_index MATCH ${fts}`, ...filterConditions(options)];
  const whereClause = sql.join(conditions, sql` AND `);

  const orderBy =
    options.sort === "title"
      ? sql`title COLLATE NOCASE ASC`
      : options.sort === "date"
        ? // Empty strings sort to the end so docs with a real publishedAt come first.
          sql`CASE WHEN published_at = '' THEN 1 ELSE 0 END, published_at DESC`
        : sql`bm25(cms_search_index)`;

  const rows = (await db.all(
    sql`SELECT
      collection,
      doc_id AS "docId",
      locale,
      title,
      url,
      published_at AS "publishedAt",
      snippet(cms_search_index, 1, ${MARK_OPEN}, ${MARK_CLOSE}, '…', 12) AS snippet,
      title || ' ' || body AS "scoringText",
      bm25(cms_search_index) AS rank
    FROM cms_search_index
    WHERE ${whereClause}
    ORDER BY ${orderBy}
    LIMIT ${limit}`,
  )) as SearchRow[];
  return rows;
};

const rankResults = (query: string, rows: SearchRow[], options: SearchOptions): SearchResult[] => {
  const mapped = rows.map((row) => ({
    collection: row.collection,
    docId: row.docId,
    locale: row.locale && row.locale !== "" ? row.locale : null,
    title: row.title,
    url: row.url,
    publishedAt: row.publishedAt && row.publishedAt !== "" ? row.publishedAt : null,
    snippet: escapeHtml(row.snippet).split(MARK_OPEN).join("<mark>").split(MARK_CLOSE).join("</mark>"),
    rank: row.rank,
    _scoringText: row.scoringText,
  }));

  // Fuzzy filter runs regardless of sort mode — it's a correctness gate, not
  // a ranking concern. FTS5's trigram OR is permissive by design (to catch
  // typos); without this filter, a random string like "kikkomaanidkssoecncru"
  // matches any doc that happens to contain any 3-char slice.
  const queryTerms = searchTerms(query);
  const scored = mapped
    .map((row) => ({ row, fuzz: fuzzyScore(queryTerms, row._scoringText) }))
    .filter((entry): entry is { row: (typeof mapped)[number]; fuzz: number } => entry.fuzz !== null);

  // Relevance mode re-sorts by fuzzy distance (bm25 tiebreaker). Title/date
  // sorts stay in the order SQL already gave us — Array.filter is stable.
  if ((options.sort ?? "relevance") === "relevance") {
    scored.sort((a, b) => {
      if (a.fuzz !== b.fuzz) return a.fuzz - b.fuzz;
      return a.row.rank - b.row.rank;
    });
  }

  return scored.map(({ row }) => {
    const { _scoringText, ...rest } = row;
    return rest;
  });
};

/**
 * Full rebuild: clears the index and re-indexes every document in every searchable collection.
 * Safe to run at any time; used by `pnpm cms:reindex`.
 */
export const reindexAll = async (
  collections: CollectionConfig[],
  locales: string[],
  defaultLocale?: string | null,
): Promise<{ indexed: number }> => {
  await ensureSearchSchema();
  const db = await getDb();
  await executeSql(db, sql`DELETE FROM cms_search_index`);

  const schema = getSchema();
  let indexed = 0;

  for (const collection of collections) {
    if (!isCollectionSearchable(collection)) continue;
    const tables = schema.cmsTables[collection.slug] as { main: any } | undefined;
    if (!tables) continue;

    const rows = await db.select().from(tables.main);
    for (const row of rows) {
      const doc = row as Record<string, unknown>;
      await indexDocument(collection, String(doc._id), locales, defaultLocale);
      indexed++;
    }
  }

  return { indexed };
};

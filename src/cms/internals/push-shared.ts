// The safety gates both `kide push` dialects share.

// The search index tables are created lazily at runtime (ensureSearchSchema) and are not
// part of the Drizzle schema, so a diff always wants to drop them. Skip those statements.
export const isSearchIndexStatement = (stmt: string) => /\bcms_search_index/i.test(stmt);

// Destructive statements abort unless explicitly approved:
//   pnpm cms:push --allow-data-loss     (or ALLOW_DATA_LOSS=1)
export const allowDataLoss = process.argv.includes("--allow-data-loss") || process.env.ALLOW_DATA_LOSS === "1";

// drizzle-kit's hasDataLoss misses plain DROP COLUMN — classify statement shapes too.
// (`__new_` is drizzle's SQLite table-recreate pattern: create copy, insert-select, drop old.)
export const isDestructive = (stmt: string) =>
  /\bDROP\s+TABLE\b|\bDROP\s+COLUMN\b|\bDELETE\s+FROM\b|\bTRUNCATE\b|__new_/i.test(stmt);

const snakeCase = (value: string) =>
  value
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .toLowerCase();

// Tables to drop before pushing, so a column rename/drop becomes a non-interactive
// CREATE (data loss — intended for a dev DB you're repopulating). Accepts a comma
// list of collection slugs or table names; expands to the collection's
// _translations/_versions tables too.
//   RECREATE=pages,posts pnpm cms:push      (or --recreate=pages,posts)
export const parseRecreate = (): string[] => {
  const arg = process.argv.find((a) => a.startsWith("--recreate="))?.slice("--recreate=".length);
  const raw = process.env.RECREATE ?? arg ?? "";
  const tables = new Set<string>();
  // Same slug → table-name mapping as the generator, so e.g. front-page finds cms_front_page.
  for (const name of raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const base = name.startsWith("cms_") ? name : `cms_${snakeCase(name)}`;
    tables.add(base);
    tables.add(`${base}_translations`);
    tables.add(`${base}_versions`);
  }
  return [...tables];
};

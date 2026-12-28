import { eq } from "drizzle-orm";

import { documentRoute, type CollectionConfig } from "./define";
import { getDb } from "./runtime";
import { getSchema } from "./schema";

type Row = Record<string, unknown>;
type Parent = { slug: string; parentId: string } | null;

export type DocumentRouteOptions = {
  locale?: string | null;
  defaultLocale?: string | null;
  /** Which version of the parents to read: the live one (default) or, for previews, the working one. */
  status?: "published" | "any";
  /** Share one map between calls that resolve many documents, so each parent is read once. */
  parents?: Map<string, Promise<Parent>>;
  /** Connection to read with; inside a transaction, a second one could wait forever. */
  db?: any;
};

/** The row as visitors see it: values saved after publishing are pending in the row, the live ones in `_published`. */
export const withPublishedValues = (row: Row): Row => {
  if (typeof row._published !== "string") return row;
  try {
    return { ...row, ...JSON.parse(row._published) };
  } catch {
    return row;
  }
};

const readParent = async (
  collection: CollectionConfig,
  id: string,
  locale: string | null,
  published: boolean,
  db: any,
): Promise<Parent> => {
  const tables = getSchema().cmsTables[collection.slug] as { main: any; translations?: any } | undefined;
  if (!tables) return null;
  const live = (row: Row) => (published ? withPublishedValues(row) : row);
  const hidden = (row: Row) => published && !!collection.drafts && row._status !== "published";

  const [row] = (await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1)) as Row[];
  if (!row || hidden(row)) return null;
  const values = live(row);
  let slug = String(values.slug ?? "");

  if (locale && locale !== row._sourceLocale && tables.translations && collection.fields.slug?.translatable) {
    const rows = (await db.select().from(tables.translations).where(eq(tables.translations._entityId, id))) as Row[];
    const translation = rows.find((entry) => entry._languageCode === locale);
    if (translation && !hidden(translation)) slug = String(live(translation).slug || slug);
  }
  return { slug, parentId: String(values[collection.parentField!] ?? "") };
};

/** `documentRoute` with the slugs of the document's parent pages in front, for collections with a `parentField`. */
export const resolveDocumentRoute = async (
  collection: CollectionConfig,
  doc: Row,
  { locale = null, defaultLocale = null, status = "published", parents = new Map(), db }: DocumentRouteOptions = {},
): Promise<string> => {
  const slugs = [String(doc.slug ?? "")];
  const seen = new Set([String(doc._id ?? "")]);
  let parentId = collection.parentField ? String(doc[collection.parentField] ?? "") : "";

  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const key = [collection.slug, parentId, locale, status].join(":");
    if (!parents.has(key))
      parents.set(key, readParent(collection, parentId, locale, status === "published", db ?? (await getDb())));
    const parent = await parents.get(key)!;
    if (!parent) break;
    // The front page is the site root, so it adds nothing to the path of the pages under it.
    if (parent.slug && parent.slug !== "home") slugs.unshift(parent.slug);
    parentId = parent.parentId;
  }
  return documentRoute(collection, { ...doc, slug: slugs.join("/") }, locale, defaultLocale);
};

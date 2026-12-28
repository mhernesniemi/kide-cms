import { and, asc, desc, eq, inArray, like, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { setCloudflareImageMode } from "./image";
import { nanoid } from "nanoid";

import { setUsageConfig } from "./asset-usage";
import { removeCollaborationFor } from "./collaboration";
import { recordAudit, type AuditActor } from "./audit";
import { hashPassword, MIN_PASSWORD_LENGTH } from "./auth";
import {
  AUTH_USERS_COLLECTION,
  deleteUserAuthData,
  registerAuthConfig,
  revokeUserSessions,
  setCredentialPassword,
} from "./auth-engine";
import type { CMSConfig, CollectionConfig, FieldConfig, RichTextDocument } from "./define";
import { assertParentFields, documentRoute, getCollectionMap, getTranslatableFieldNames } from "./define";
import { resolveDocumentRoute, type DocumentRouteOptions } from "./document-route";
import { isPostgres } from "./dialect";
import { getDb, trackTask } from "./runtime";
import { getSchema } from "./schema";
import { indexDocument, isCollectionSearchable, reindexChildren, removeDocument } from "./search";
import { drainTasks, enqueueTask, pruneTasks, tickSchedules, type EnqueueTaskOptions } from "./tasks";
import { cloneValue, createRichTextFromPlainText, slugify } from "./values";
import { dispatchWebhooks } from "./webhooks";

/**
 * Operators for a `where` key. Scalar fields: `ne`, `gt`, `gte`, `lt`, `lte`, `in`,
 * `notIn` (`ne: null` = "is set"). Array fields (`hasMany` relations, `array`):
 * `contains` (has this item), `in` (has any of), `notIn` (has none of).
 */
export type WhereOperators = {
  ne?: unknown;
  gt?: unknown;
  gte?: unknown;
  lt?: unknown;
  lte?: unknown;
  in?: unknown[];
  notIn?: unknown[];
  contains?: unknown;
};

export type FindOptions = {
  /** A plain value means equality; a `WhereOperators` object ANDs its operators. */
  where?: Record<string, unknown>;
  sort?: {
    field: string;
    direction: "asc" | "desc";
  };
  limit?: number;
  offset?: number;
  status?: "draft" | "published" | "scheduled" | "any";
  locale?: string;
  /**
   * With `locale`: `"fallback"` (default) returns every document, overlaying the
   * translation when one exists; `"exact"` returns only documents that exist in
   * that locale — their source locale, or a translation row. Use `"exact"` for
   * listings and `"fallback"` for single-document routes. `"missing"` is the
   * complement of `"exact"`: documents that don't exist in that locale yet
   * (e.g. a translation to-do list).
   */
  availability?: "fallback" | "exact" | "missing";
  search?: string;
};

type RuntimeContext = {
  user?: {
    id: string;
    role?: string;
    email?: string;
    [key: string]: unknown;
  } | null;
  cache?: {
    invalidate: (opts: { tags: string[] }) => void | Promise<void>;
  };
  /** Bypass access rules (server-side / migration / system operations). */
  _system?: boolean;
  /**
   * Skip the fire-and-forget search (re)indexing this operation would trigger.
   * Useful for bulk imports — index once afterwards with `reindexAll()`.
   */
  _skipSearch?: boolean;
};

type CMSOperation = "read" | "create" | "update" | "delete" | "publish" | "schedule";

const now = () => new Date().toISOString();

const pick = (input: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter((key) => key in input).map((key) => [key, input[key]]));

const isJsonField = (field: FieldConfig) =>
  field.type === "richText" ||
  field.type === "content" ||
  field.type === "array" ||
  field.type === "json" ||
  field.type === "blocks" ||
  (field.type === "relation" && field.hasMany);

const isArrayValuedField = (field: FieldConfig | undefined) =>
  !!field && (field.type === "array" || (field.type === "relation" && !!field.hasMany));

const WHERE_OPERATORS = new Set(["ne", "gt", "gte", "lt", "lte", "in", "notIn", "contains"]);
const SCALAR_OPERATORS = new Set(["ne", "gt", "gte", "lt", "lte", "in", "notIn"]);
const ARRAY_OPERATORS = new Set(["contains", "in", "notIn"]);

const isOperatorObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);

// Raw SQL skips drizzle's column mapper, so booleans must be bound as SQLite's 0/1 and dates as ISO text.
const bindWhereValue = (value: unknown) => {
  if (typeof value === "boolean") return isPostgres() ? value : value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && value !== null) return JSON.stringify(value);
  return value;
};

/**
 * A field's value as published reads see it: the `_published` snapshot holds the live
 * values while a published document has pending draft edits in the main row.
 */
const publishedValue = (collection: CollectionConfig, tables: any, key: string): unknown => {
  const field = collection.fields[key];
  if (!tables.main._published || !field) return tables.main[key];
  return snapshotValue(field, tables.main._published, tables.main[key], key);
};

const translationPublishedValue = (collection: CollectionConfig, tr: any, key: string): unknown => {
  const field = collection.fields[key];
  if (!tr._published || !field) return tr[key];
  return snapshotValue(field, tr._published, tr[key], key);
};

/** The snapshot's value for `key` when the snapshot has the key (even as JSON null), else the column. */
const snapshotValue = (field: FieldConfig, snapshot: unknown, column: unknown, key: string): SQL => {
  if (isPostgres()) {
    const entry = sql`((${snapshot})::jsonb -> ${key}::text)`;
    // `-> key` is SQL NULL only when the key is missing, like SQLite's json_type.
    if (isJsonField(field))
      return sql`(CASE WHEN ${entry} IS NOT NULL THEN NULLIF(${entry}, 'null'::jsonb)::text ELSE ${column} END)`;
    const text = sql`((${snapshot})::jsonb ->> ${key}::text)`;
    const typed =
      field.type === "number"
        ? sql`${text}::double precision`
        : field.type === "boolean"
          ? sql`${text}::boolean`
          : text;
    return sql`(CASE WHEN ${entry} IS NOT NULL THEN ${typed} ELSE ${column} END)`;
  }
  const path = `$.${key}`;
  const value = sql`(CASE WHEN json_type(${snapshot}, ${path}) IS NOT NULL THEN json_extract(${snapshot}, ${path}) ELSE ${column} END)`;
  // A CASE has no column affinity; the CAST restores it so "3" still matches a number field.
  if (isJsonField(field)) return value;
  return field.type === "number" || field.type === "boolean"
    ? sql`CAST(${value} AS NUMERIC)`
    : sql`CAST(${value} AS TEXT)`;
};

/** Rows of a JSON array column; anything that isn't an array has no members, as with SQLite's json_each on null. */
const jsonMembers = (column: unknown, match: SQL): SQL => {
  if (!isPostgres()) return sql`EXISTS (SELECT 1 FROM json_each(${column}) WHERE json_each.value ${match})`;
  const json = sql`NULLIF(${column}, '')::jsonb`;
  const array = sql`(CASE WHEN jsonb_typeof(${json}) = 'array' THEN ${json} ELSE '[]'::jsonb END)`;
  return sql`EXISTS (SELECT 1 FROM jsonb_array_elements_text(${array}) AS member(value) WHERE member.value ${match})`;
};

/** Stable fingerprint of a document's translatable values; translations store it to detect an outdated original. */
export const translatableHash = (collection: CollectionConfig, doc: Record<string, unknown>): string => {
  const text = JSON.stringify(getTranslatableFieldNames(collection).map((name) => doc[name] ?? null));
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
};

export type LocaleState = {
  status: "draft" | "published" | "scheduled" | "changed";
  updatedAt?: string;
  /** The original changed after this translation was last saved. */
  outdated?: boolean;
};

const NEVER = sql`1 = 0`;
const ALWAYS = sql`1 = 1`;

const operatorCondition = (column: unknown, op: string, value: unknown, arrayValued: boolean): SQL => {
  // Postgres array members are text; SQLite's json_each keeps the JSON type.
  const bind = (item: unknown) => (arrayValued && isPostgres() ? String(bindWhereValue(item)) : bindWhereValue(item));
  const list = () =>
    sql.join(
      (value as unknown[]).map((item) => sql`${bind(item)}`),
      sql`, `,
    );
  if (arrayValued) {
    const members = (match: SQL) => jsonMembers(column, match);
    if (op === "contains") return members(sql`= ${bind(value)}`);
    if (op === "in") return (value as unknown[]).length === 0 ? NEVER : members(sql`IN (${list()})`);
    return (value as unknown[]).length === 0 ? ALWAYS : sql`NOT ${members(sql`IN (${list()})`)}`;
  }
  switch (op) {
    case "ne":
      return value === null
        ? sql`${column} IS NOT NULL`
        : sql`(${column} IS NULL OR ${column} <> ${bindWhereValue(value)})`;
    case "gt":
      return sql`${column} > ${bindWhereValue(value)}`;
    case "gte":
      return sql`${column} >= ${bindWhereValue(value)}`;
    case "lt":
      return sql`${column} < ${bindWhereValue(value)}`;
    case "lte":
      return sql`${column} <= ${bindWhereValue(value)}`;
    case "in":
      return (value as unknown[]).length === 0 ? NEVER : sql`${column} IN (${list()})`;
    default:
      return (value as unknown[]).length === 0 ? ALWAYS : sql`(${column} IS NULL OR ${column} NOT IN (${list()}))`;
  }
};

const SYSTEM_FILTER_COLUMNS = new Set([
  "_id",
  "_status",
  "_createdAt",
  "_updatedAt",
  "_publishedAt",
  "_publishAt",
  "_unpublishAt",
  "_sourceLocale",
]);

/** Columns an untrusted caller must not range-probe: credentials, internals and fields behind a read rule. */
const isHiddenFromFilters = (collection: CollectionConfig, key: string) => {
  const field = collection.fields[key];
  if (!field) return !SYSTEM_FILTER_COLUMNS.has(key);
  return (!!collection.auth && key === "password") || !!field.access?.read;
};

/**
 * Turn a `where` filter into SQL conditions. A plain value is equality (unchanged
 * behavior); an object is a set of operators ANDed together. Keys that aren't
 * columns are ignored. With `locale`, translatable fields match their effective
 * (translation-overlaid) value; with `published`, fields match the published snapshot.
 */
const buildWhereConditions = (
  collection: CollectionConfig,
  tables: any,
  where: Record<string, unknown> | undefined,
  options: { locale?: string; system?: boolean; published?: boolean },
): { conditions: SQL[]; byCandidates: boolean } => {
  const conditions: SQL[] = [];
  let byCandidates = false;
  if (!where) return { conditions, byCandidates };
  const translatableFields = new Set(getTranslatableFieldNames(collection));

  for (const [key, value] of Object.entries(where)) {
    if (!(key in tables.main)) continue;
    const field = collection.fields[key];
    const arrayValued = isArrayValuedField(field);

    let match: (column: unknown) => SQL;
    if (isOperatorObject(value)) {
      const ops = Object.entries(value).filter(([, operand]) => operand !== undefined);
      // Skipping it would widen the filter — and deleteMany would clear the collection.
      if (ops.length === 0) throw new Error(`Empty where operator object on ${collection.slug}.${key}.`);
      if (!options.system && isHiddenFromFilters(collection, key)) {
        throw new Error(`Cannot filter ${collection.slug}.${key} with operators.`);
      }
      if (field && !arrayValued && isJsonField(field)) {
        throw new Error(`Field ${collection.slug}.${key} (${field.type}) doesn't support where operators.`);
      }
      const allowed = arrayValued ? ARRAY_OPERATORS : SCALAR_OPERATORS;
      for (const [op] of ops) {
        if (!WHERE_OPERATORS.has(op)) throw new Error(`Unknown where operator "${op}" on ${collection.slug}.${key}.`);
        if (!allowed.has(op)) {
          throw new Error(
            `where operator "${op}" isn't supported on ${arrayValued ? "array" : "scalar"} field ${collection.slug}.${key}.`,
          );
        }
        const isList = op === "in" || op === "notIn";
        if (isList !== Array.isArray(value[op])) {
          throw new Error(
            `where operator "${op}" on ${collection.slug}.${key} expects ${isList ? "an array" : "a single value"}.`,
          );
        }
        if (isList && (value[op] as unknown[]).some((item) => item === null || item === undefined)) {
          throw new Error(`where operator "${op}" on ${collection.slug}.${key} can't list null; use ne: null.`);
        }
      }
      match = (column) => {
        const parts = ops.map(([op, operand]) => operatorCondition(column, op, operand, arrayValued));
        return parts.length === 1 ? parts[0] : and(...parts)!;
      };
    } else {
      match = (column) => sql`${column} = ${bindWhereValue(value)}`;
    }

    const mainValue = options.published ? publishedValue(collection, tables, key) : tables.main[key];

    if (options.locale && tables.translations && translatableFields.has(key)) {
      // Translatable fields live in the translations table for non-default locales:
      // match the translation when one exists for this locale, the main-table value
      // otherwise. Without this, e.g. findOne({ slug, locale: "en" }) can never match
      // a translated slug.
      const tr = tables.translations;
      const live = options.published && tr._status ? sql` AND ${tr._status} = 'published'` : sql``;
      const trValue = options.published ? translationPublishedValue(collection, tr, key) : tr[key];
      conditions.push(
        sql`(EXISTS (SELECT 1 FROM ${tr} WHERE ${tr._entityId} = ${tables.main._id} AND ${tr._languageCode} = ${options.locale}${live} AND ${match(trValue)}) OR (${match(mainValue)} AND NOT EXISTS (SELECT 1 FROM ${tr} WHERE ${tr._entityId} = ${tables.main._id} AND ${tr._languageCode} = ${options.locale}${live} AND ${trValue} IS NOT NULL)))`,
      );
    } else if (mainValue !== tables.main[key]) {
      // Candidates come from the column's own index plus the few documents with
      // pending drafts (pending index; `> ''` keeps it a range seek); the
      // snapshot-aware match then decides.
      const main = tables.main;
      byCandidates = true;
      conditions.push(
        sql`${main._id} IN (SELECT ${main._id} FROM ${main} WHERE ${match(main[key])} UNION ALL SELECT ${main._id} FROM ${main} WHERE ${main._published} > '')`,
        match(mainValue),
      );
    } else if (isOperatorObject(value)) {
      conditions.push(match(tables.main[key]));
    } else {
      conditions.push(eq(tables.main[key], value));
    }
  }
  return { conditions, byCandidates };
};

// With snapshot candidates in play, the unary + keeps SQLite (no ANALYZE stats) from
// picking the low-selectivity _status index over the candidate _id lookup.
const statusCondition = (tables: any, status: string, byCandidates: boolean) =>
  byCandidates && !isPostgres() ? sql`+${tables.main._status} = ${status}` : eq(tables.main._status, status);

// Postgres sorts nulls last ascending; SQLite sorts them first. Keep SQLite's order everywhere.
const orderByValue = (column: any, direction: "asc" | "desc" | undefined) => {
  if (!isPostgres()) return direction === "desc" ? desc(column) : asc(column);
  return direction === "desc" ? sql`${column} DESC NULLS LAST` : sql`${column} ASC NULLS FIRST`;
};

const ensureCollection = (config: CMSConfig, slug: string) => {
  const collection = getCollectionMap(config)[slug];
  if (!collection) {
    const available = config.collections.map((collectionEntry) => collectionEntry.slug).join(", ");
    throw new Error(`Unknown collection "${slug}". Available collections: ${available}`);
  }
  return collection;
};

const getDefaultStatus = (collection: CollectionConfig) => (collection.drafts ? "draft" : "published");

const isEmptyValue = (value: unknown) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

const coerceString = (value: unknown) => (value === null ? "" : String(value).trim());
const coerceNumber = (value: unknown) => (value === "" || value === null ? undefined : Number(value));
const coerceBoolean = (value: unknown) =>
  value === true || value === "true" || value === "on" || value === 1 || value === "1";

const coerceRelation = (field: FieldConfig, value: unknown) => {
  if (!("hasMany" in field && field.hasMany)) return value ? String(value) : "";
  if (Array.isArray(value)) return value.map((item) => String(item));

  const stringValue = String(value).trim();
  if (stringValue.startsWith("[")) {
    try {
      const parsed = JSON.parse(stringValue);
      if (Array.isArray(parsed)) return parsed.map((item: unknown) => String(item)).filter(Boolean);
    } catch {
      // fall through to comma split
    }
  }

  return stringValue
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
};

const coerceArray = (value: unknown) => {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    return value
      .split(/\n|,/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
};

const coerceJsonOrBlocks = (field: FieldConfig, value: unknown) => {
  const fallback = field.defaultValue ?? (field.type === "blocks" ? [] : {});
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? JSON.parse(trimmed) : fallback;
  }
  return value ?? fallback;
};

/** `{}` or a rich-text/content root with no children: what a cleared or inherited field reads back as. */
const isEmptyDocument = (value: unknown) =>
  !!value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.keys(value).length === 0 ||
    ((value as { type?: unknown }).type === "root" &&
      Array.isArray((value as { children?: unknown }).children) &&
      (value as { children: unknown[] }).children.length === 0));

const coerceRichText = (value: unknown) => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed?.type === "root") return parsed;
      } catch {}
    }
    return createRichTextFromPlainText(value);
  }
  return (value as RichTextDocument | undefined) ?? createRichTextFromPlainText("");
};

const coerceFieldValue = (field: FieldConfig, value: unknown): unknown => {
  if (value === undefined) return undefined;

  switch (field.type) {
    case "text":
    case "slug":
    case "email":
    case "image":
    case "date":
      return coerceString(value);
    case "number":
      return coerceNumber(value);
    case "boolean":
      return coerceBoolean(value);
    case "select":
      return value === "" || value === null ? "" : String(value);
    case "relation":
      return coerceRelation(field, value);
    case "array":
      return coerceArray(value);
    case "json":
    case "blocks":
      return coerceJsonOrBlocks(field, value);
    case "richText":
    case "content":
      return coerceRichText(value);
    default:
      return value;
  }
};

/** "seoDescription" -> "Seo description", unless the field declares a label. */
const fieldLabel = (fieldName: string, field: FieldConfig): string =>
  field.label ??
  fieldName
    .replace(/^_+/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());

export class FieldError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = "FieldError";
    this.field = field;
  }
}

const prepareIncomingData = (
  collection: CollectionConfig,
  input: Record<string, unknown>,
  locale: string | undefined,
  existing?: Record<string, unknown>,
) => {
  const data: Record<string, unknown> = {};
  const translatableFields = new Set(getTranslatableFieldNames(collection));

  for (const [fieldName, field] of Object.entries(collection.fields)) {
    if (locale && !translatableFields.has(fieldName)) continue;
    if (!locale && translatableFields.has(fieldName) && input[fieldName] === undefined && existing) continue;

    const rawValue = input[fieldName];
    const coercedValue = coerceFieldValue(field, rawValue);

    if (coercedValue === undefined) {
      if (!existing && field.defaultValue !== undefined) {
        data[fieldName] = cloneValue(field.defaultValue);
      }
      continue;
    }

    data[fieldName] = coercedValue;
  }

  for (const [fieldName, field] of Object.entries(collection.fields)) {
    if (field.type !== "slug") continue;
    if (!isEmptyValue(data[fieldName])) {
      data[fieldName] = slugify(String(data[fieldName]));
      continue;
    }
    const sourceField = field.from;
    const sourceValue = sourceField ? (data[sourceField] ?? input[sourceField]) : undefined;
    if (sourceValue) data[fieldName] = slugify(String(sourceValue));
  }

  for (const [fieldName, field] of Object.entries(collection.fields)) {
    // An empty translation field inherits the original, which satisfies `required`.
    if (!field.required || locale) continue;
    const candidate = data[fieldName] ?? existing?.[fieldName];
    if (isEmptyValue(candidate)) throw new FieldError(fieldName, `${fieldLabel(fieldName, field)} is required.`);
  }

  for (const [fieldName, field] of Object.entries(collection.fields)) {
    const maxItems = "maxItems" in field ? field.maxItems : undefined;
    if (!maxItems) continue;
    const candidate = data[fieldName] ?? existing?.[fieldName];
    if (Array.isArray(candidate) && candidate.length > maxItems) {
      throw new FieldError(
        fieldName,
        `${fieldLabel(fieldName, field)} allows at most ${maxItems} item${maxItems === 1 ? "" : "s"}.`,
      );
    }
  }

  return data;
};

const serializeForDb = (collection: CollectionConfig, data: Record<string, unknown>): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const field = collection.fields[key];
    result[key] = field && isJsonField(field) && value !== undefined && value !== null ? JSON.stringify(value) : value;
  }
  return result;
};

const deserializeFromDb = (collection: CollectionConfig, row: Record<string, unknown>): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...row };
  for (const [key, field] of Object.entries(collection.fields)) {
    if (isJsonField(field) && typeof result[key] === "string") {
      try {
        result[key] = JSON.parse(result[key] as string);
      } catch {
        // leave as string if not valid JSON
      }
    }
  }
  return result;
};

/** Auth collections are default-deny: admin-only, non-admins limited to their own row. */
const defaultAuthAccess = (operation: CMSOperation, context: RuntimeContext, doc?: Record<string, unknown> | null) => {
  const user = context.user;
  if (!user) return false;
  if (user.role === "admin") return true;
  if (operation === "read" || operation === "update") return !!doc && doc._id === user.id;
  return false;
};

/** Auth collections have an implicit read rule, so reads need per-document filtering. */
const hasReadRule = (collection: CollectionConfig) => !!collection.access?.read || !!collection.auth;

const canAccess = async (
  collection: CollectionConfig,
  operation: CMSOperation,
  context: RuntimeContext,
  doc?: Record<string, unknown> | null,
) => {
  if (context._system) return true;
  const rule = collection.access?.[operation];
  if (rule) {
    return rule({ user: context.user ?? null, doc: doc ?? null, operation, collection: collection.slug });
  }
  if (collection.auth) return defaultAuthAccess(operation, context, doc);
  return true;
};

/** SQL predicate: another admin besides `excludeId` exists — for the atomic last-admin guards. */
const anotherAdminExists = (mainTable: any, excludeId: string) =>
  sql`EXISTS (SELECT 1 FROM ${mainTable} WHERE role = 'admin' AND _id != ${excludeId})`;

/** Count admin rows in an auth collection's main table. */
const countAdmins = async (db: any, mainTable: any): Promise<number> => {
  const rows = await db.select({ _id: mainTable._id }).from(mainTable).where(eq(mainTable.role, "admin"));
  return rows.length;
};

const canWriteAuthField = (fieldName: string, context: RuntimeContext, doc?: Record<string, unknown> | null) => {
  const user = context.user;
  if (user?.role === "admin") return true;
  if (fieldName === "role") return false;
  return !!user && !!doc && doc._id === user.id;
};

/** On create only `role` is privileged; a password on a new account escalates nothing. */
const stripProtectedAuthFields = (
  collection: CollectionConfig,
  data: Record<string, unknown>,
  context: RuntimeContext,
  operation: "create" | "update",
  doc?: Record<string, unknown> | null,
) => {
  if (!collection.auth || context._system) return;
  const protectedFields = operation === "create" ? ["role"] : ["role", "password"];
  for (const fieldName of protectedFields) {
    if (data[fieldName] === undefined) continue;
    if (collection.fields[fieldName]?.access?.update) continue;
    if (!canWriteAuthField(fieldName, context, doc)) delete data[fieldName];
  }
};

const stripUnwritableFields = async (
  collection: CollectionConfig,
  data: Record<string, unknown>,
  context: RuntimeContext,
  doc: Record<string, unknown> | null,
) => {
  if (context._system) return;
  const operation = doc ? "update" : "create";
  const accessCtx = { user: context.user ?? null, doc, operation, collection: collection.slug };
  for (const [fieldName, field] of Object.entries(collection.fields)) {
    if (!field.access?.update || data[fieldName] === undefined) continue;
    if (!(await field.access.update(accessCtx))) delete data[fieldName];
  }
};

/** Unreadable fields are omitted entirely, matching how `password` is handled. */
const stripUnreadableFields = async (
  collection: CollectionConfig,
  doc: Record<string, unknown>,
  context: RuntimeContext,
) => {
  if (context._system) return doc;
  const accessCtx = { user: context.user ?? null, doc, operation: "read", collection: collection.slug };
  const denied: string[] = [];
  for (const [fieldName, field] of Object.entries(collection.fields)) {
    if (field.access?.read && !(await field.access.read(accessCtx))) denied.push(fieldName);
  }
  if (denied.length === 0) return doc;
  const result = { ...doc };
  for (const fieldName of denied) delete result[fieldName];
  // The pending-draft snapshot carries the same fields; strip them there too.
  if (typeof result._published === "string") {
    try {
      const snapshot = JSON.parse(result._published);
      for (const fieldName of denied) delete snapshot[fieldName];
      result._published = JSON.stringify(snapshot);
    } catch {
      delete result._published;
    }
  }
  return result;
};

const collectionHasFieldReadRules = (collection: CollectionConfig) =>
  Object.values(collection.fields).some((field) => !!field.access?.read);

const getHookContext = (collection: CollectionConfig, operation: string, context: RuntimeContext) => ({
  user: context.user ?? null,
  operation,
  collection: collection.slug,
  timestamp: now(),
  cache: context.cache,
});

const toAuditActor = (context: RuntimeContext): AuditActor => {
  if (!context.user) return null;
  return {
    id: context.user.id,
    email: context.user.email ?? "",
    role: context.user.role ?? "",
  };
};

const auditContent = (action: string, slug: string, resourceId: string, context: RuntimeContext) => {
  trackTask(
    recordAudit({
      action,
      resourceType: "content",
      resourceCollection: slug,
      resourceId,
      actor: toAuditActor(context),
    }),
  );
};

const syncSearch = (config: CMSConfig, collection: CollectionConfig, docId: string) => {
  if (!isCollectionSearchable(collection)) return;
  const locales = config.locales?.supported ?? [];
  trackTask(indexDocument(collection, docId, locales, config.locales?.default));
};

const removeSearch = (config: CMSConfig, collection: CollectionConfig, docId: string) => {
  if (!isCollectionSearchable(collection)) return;
  const locales = config.locales?.supported ?? [];
  const defaultLocale = config.locales?.default;
  trackTask(
    removeDocument(collection.slug, docId).then(() => reindexChildren(collection, docId, locales, defaultLocale)),
  );
};

// Test-only: pauses update() before its role write, to force a concurrency test's interleaving.
export const __testHooks = { beforeRoleWrite: null as null | (() => Promise<void>) };

const getTableRefs = async (collectionSlug: string) => {
  const tables = getSchema().cmsTables[collectionSlug] as {
    main: any;
    translations?: any;
    versions?: any;
  };

  if (!tables) throw new Error(`No tables found for collection "${collectionSlug}".`);
  return tables;
};

const isAdminAuthCollection = (collection: CollectionConfig) =>
  !!collection.auth && collection.slug === AUTH_USERS_COLLECTION;

/**
 * Passwords live in Better Auth's credential accounts, never on the users row (or its
 * versions); emails are stored lowercased because that's how sign-in looks them up.
 */
const takeCredentialHash = (collection: CollectionConfig, input: Record<string, unknown>) => {
  if (!isAdminAuthCollection(collection)) return null;
  if (typeof input.email === "string") input.email = input.email.trim().toLowerCase();
  if (!("password" in input)) return null;
  const value = input.password;
  delete input.password;
  return typeof value === "string" && value ? value : null;
};

/**
 * A validation failure that knows which field caused it, so the admin can point at
 * the offending input instead of showing a toast and leaving the editor to hunt.
 */
export const createCms = (config: CMSConfig) => {
  // A partially-evaluated config here means a module cycle: cms.config.ts
  // statically imported a module that itself imports the generated API (which
  // imports cms.config.ts back). Fail with a diagnosis instead of a cryptic
  // "reading 'collections'" crash at first use.
  if (!config?.collections) {
    throw new Error(
      "createCms received an incomplete config — usually a module cycle: cms.config.ts statically imports " +
        "a module that uses the generated cms API. Register such code lazily instead, e.g. " +
        '"my.task": () => import("@/lib/handler").then((mod) => mod.run()).',
    );
  }
  assertParentFields(config);
  registerAuthConfig(config);
  const collectionMap = getCollectionMap(config);

  // Lets assets.delete() check whether a file is still referenced without every
  // caller having to thread the config in.
  setUsageConfig(config);
  setCloudflareImageMode(config.images?.cloudflare);

  // Webhook `name` routes deliveries — must be unique and non-empty.
  const webhookNames = (config.admin?.webhooks ?? []).map((webhook) => webhook.name.trim());
  if (webhookNames.some((name) => name === "")) {
    throw new Error("A webhook in admin.webhooks has a blank name — names must be unique and non-empty.");
  }
  const seenWebhookNames = new Set<string>();
  for (const name of webhookNames) {
    if (seenWebhookNames.has(name)) {
      throw new Error(`Duplicate webhook name "${name}" in admin.webhooks — names must be unique.`);
    }
    seenWebhookNames.add(name);
  }

  const createCollectionApi = (slug: string) => {
    const collection = ensureCollection(config, slug);

    const supportedLocales = config.locales?.supported ?? [];
    /** Locale the base row is written in; undefined when the project has no locales. */
    const sourceLocaleOf = (doc: Record<string, unknown>): string | undefined =>
      config.locales ? String(doc._sourceLocale ?? config.locales.default) : undefined;
    const resolveSourceLocale = (value: unknown): string => {
      if (value === undefined || value === null || value === "") return config.locales!.default;
      const locale = String(value);
      if (!supportedLocales.includes(locale)) throw new Error(`Locale "${locale}" is not in locales.supported.`);
      return locale;
    };
    /**
     * `availability: "exact"` — the document must exist in the requested locale;
     * `"missing"` — it must not (neither its source locale nor a translation).
     */
    const availabilityCondition = (
      tables: any,
      options: { locale?: string; availability?: string },
      published = false,
    ) => {
      const { availability } = options;
      if (!options.locale || (availability !== "exact" && availability !== "missing")) return null;
      if (!tables.translations || !config.locales) return null;
      const tr = tables.translations;
      const live = published && tr._status ? sql` AND ${tr._status} = 'published'` : sql``;
      const exists = sql`(${tables.main._sourceLocale} = ${options.locale} OR EXISTS (SELECT 1 FROM ${tr} WHERE ${tr._entityId} = ${tables.main._id} AND ${tr._languageCode} = ${options.locale}${live}))`;
      return availability === "exact" ? exists : sql`NOT ${exists}`;
    };

    const visualStatus = (status: unknown, pending: unknown): LocaleState["status"] => {
      if (!collection.drafts) return "published";
      if (status === "published" && pending) return "changed";
      return status === "published" || status === "scheduled" ? status : "draft";
    };

    const overlayLocale = (
      doc: Record<string, unknown>,
      allTranslations: Array<Record<string, unknown>>,
      locale?: string | null,
      published = false,
    ) => {
      const baseDoc = { ...doc };
      const translatableFields = getTranslatableFieldNames(collection);
      const sourceLocale = sourceLocaleOf(doc);
      // Published reads see only published translations, as they were when published.
      const translations =
        published && collection.drafts
          ? allTranslations
              .filter((translation) => translation._status === "published")
              .map((translation) => {
                if (typeof translation._published !== "string") return translation;
                try {
                  return { ...translation, ...JSON.parse(translation._published) };
                } catch {
                  return translation;
                }
              })
          : allTranslations;
      const availableLocales = [
        ...new Set([
          ...(sourceLocale ? [sourceLocale] : []),
          ...translations.map((translation) => String(translation._languageCode)),
        ]),
      ];

      if (locale) {
        const translation = translations.find((entry) => entry._languageCode === locale);
        if (translation) {
          for (const fieldName of translatableFields) {
            const value = translation[fieldName];
            if (value !== undefined && value !== null && !isEmptyDocument(value)) baseDoc[fieldName] = value;
          }
        }
      }

      const result: Record<string, unknown> = {
        ...baseDoc,
        _availableLocales: availableLocales,
        _locale: locale ?? null,
      };
      if (!published && sourceLocale && translatableFields.length > 0) {
        const hash = translations.length ? translatableHash(collection, doc) : "";
        const states: Record<string, LocaleState> = {
          [sourceLocale]: {
            status: visualStatus(doc._status, doc._published),
            ...(typeof doc._updatedAt === "string" ? { updatedAt: doc._updatedAt } : {}),
          },
        };
        for (const translation of translations) {
          states[String(translation._languageCode)] = {
            status: visualStatus(translation._status ?? "published", translation._published),
            ...(typeof translation._updatedAt === "string" ? { updatedAt: translation._updatedAt } : {}),
            ...(translation._sourceHash && translation._sourceHash !== hash ? { outdated: true } : {}),
          };
        }
        result._localeStates = states;
      }
      return result;
    };

    const stripSensitiveFields = (doc: Record<string, unknown>) => {
      if (!collection.auth) return doc;
      const { password: _password, ...rest } = doc;
      return rest;
    };

    const hasFieldReadRules = collectionHasFieldReadRules(collection);

    /** Everything a document passes through on its way out of a read. */
    const finalizeRead = async (doc: Record<string, unknown>, context: RuntimeContext) => {
      const stripped = stripSensitiveFields(doc);
      if (!hasFieldReadRules) return stripped;
      return stripUnreadableFields(collection, stripped, context);
    };

    /** Read guard for the document-scoped reads that bypass `findById`. */
    const assertReadable = async (id: string, context: RuntimeContext) => {
      if (context._system) return;
      const db = await getDb();
      const tables = await getTableRefs(slug);
      const rows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
      if (rows.length === 0) return;
      const doc = deserializeFromDb(collection, rows[0] as Record<string, unknown>);
      if (!(await canAccess(collection, "read", context, doc))) {
        throw new Error(`Access denied for ${collection.slug}.`);
      }
    };

    const applyPublishedSnapshot = (row: Record<string, unknown>, status: FindOptions["status"]) => {
      const doc = deserializeFromDb(collection, row);
      if (status === "published" && typeof row._published === "string") {
        try {
          const snapshot = JSON.parse(row._published);
          for (const key of Object.keys(collection.fields)) {
            if (key in snapshot) doc[key] = snapshot[key];
          }
        } catch {}
      }
      return doc;
    };

    const filterReadableDocs = async (docs: Array<Record<string, unknown>>, context: RuntimeContext) => {
      if (!hasReadRule(collection) || context._system) return docs;
      const filtered: Array<Record<string, unknown>> = [];
      for (const doc of docs) {
        if (await canAccess(collection, "read", context, doc)) filtered.push(doc);
      }
      return filtered;
    };

    const translationRow = async (id: string, locale: string) => {
      const tables = await getTableRefs(slug);
      if (!tables.translations) return null;
      const db = await getDb();
      const rows = await db
        .select()
        .from(tables.translations)
        .where(and(eq(tables.translations._entityId, id), eq(tables.translations._languageCode, locale)))
        .limit(1);
      return (rows[0] as Record<string, unknown> | undefined) ?? null;
    };

    const translationValues = (row: Record<string, unknown>) => {
      const values: Record<string, unknown> = {};
      for (const name of getTranslatableFieldNames(collection)) {
        let value = row[name];
        if (isJsonField(collection.fields[name]) && typeof value === "string") {
          try {
            value = JSON.parse(value);
          } catch {}
        }
        values[name] = value ?? null;
      }
      return values;
    };

    const translationAccess = async (
      id: string,
      locale: string,
      operation: "update" | "publish",
      context: RuntimeContext,
    ) => {
      const db = await getDb();
      const tables = await getTableRefs(slug);
      if (!tables.translations) throw new Error(`Collection "${slug}" does not support translations.`);
      const existingRows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
      if (existingRows.length === 0) throw new Error(`${collection.labels.singular} not found.`);
      const existing = deserializeFromDb(collection, existingRows[0] as Record<string, unknown>);
      if (!(await canAccess(collection, operation, context, existing))) {
        throw new Error(`Access denied for ${collection.slug}.`);
      }
      const row = await translationRow(id, locale);
      if (!row) throw new Error(`No "${locale}" translation.`);
      return { db, tables, row, existing };
    };

    return {
      async find(options: FindOptions = {}, context: RuntimeContext = {}) {
        const db = await getDb();
        const tables = await getTableRefs(slug);
        const status = options.status ?? (collection.drafts ? "published" : "any");
        const filterAfterReadAccess = hasReadRule(collection) && !context._system;
        const published = status === "published" && !!collection.drafts;
        const readValue = (key: string) => (published ? publishedValue(collection, tables, key) : tables.main[key]);

        const where = buildWhereConditions(collection, tables, options.where, {
          locale: options.locale,
          system: context._system,
          published,
        });
        const conditions: any[] = [...where.conditions];
        if (status !== "any" && collection.drafts) {
          conditions.unshift(statusCondition(tables, status, where.byCandidates));
        }
        const availability = availabilityCondition(tables, options, published);
        if (availability) conditions.push(availability);

        if (options.search?.trim()) {
          const searchTerm = `%${options.search.trim().toLowerCase()}%`;
          const searchableTypes = new Set(["text", "slug", "email", "select"]);
          const searchConditions = Object.entries(collection.fields)
            .filter(([, field]) => searchableTypes.has(field.type))
            .filter(([name]) => name in tables.main)
            .map(([name]) => like(sql`lower(${readValue(name)})`, searchTerm));
          if (searchConditions.length > 0) {
            conditions.push(or(...searchConditions)!);
          }
        }

        let query = db.select().from(tables.main);
        if (conditions.length > 0) {
          query = query.where(conditions.length === 1 ? conditions[0] : and(...conditions)) as any;
        }

        if (options.sort) {
          if (tables.main[options.sort.field]) {
            const col = readValue(options.sort.field) as any;
            query = query.orderBy(orderByValue(col, options.sort.direction)) as any;
          }
        }

        if (!filterAfterReadAccess) {
          if (options.limit) query = query.limit(options.limit) as any;
          if (options.offset) query = query.offset(options.offset) as any;
        }

        const rows = await query;
        let docs = await filterReadableDocs(
          rows.map((row: Record<string, unknown>) => applyPublishedSnapshot(row, status)),
          context,
        );
        if (filterAfterReadAccess) {
          const start = options.offset ?? 0;
          const end = options.limit ? start + options.limit : undefined;
          docs = docs.slice(start, end);
        }

        if (tables.translations && (options.locale || config.locales)) {
          const docIds = docs.map((doc: Record<string, unknown>) => String(doc._id));
          if (docIds.length > 0) {
            const allTranslations = await db
              .select()
              .from(tables.translations)
              .where(
                sql`${tables.translations._entityId} IN (${sql.join(
                  docIds.map((id: string) => sql`${id}`),
                  sql`, `,
                )})`,
              );

            const parsedTranslations = allTranslations.map((translation: Record<string, unknown>) => {
              const parsed = { ...translation };
              const translatableFields = getTranslatableFieldNames(collection);
              for (const fieldName of translatableFields) {
                const field = collection.fields[fieldName];
                if (isJsonField(field) && typeof parsed[fieldName] === "string") {
                  try {
                    parsed[fieldName] = JSON.parse(parsed[fieldName] as string);
                  } catch {}
                }
              }
              return parsed;
            });

            return Promise.all(
              docs.map((doc: Record<string, unknown>) => {
                const docTranslations = parsedTranslations.filter(
                  (translation: Record<string, unknown>) => translation._entityId === doc._id,
                );
                return finalizeRead(overlayLocale(doc, docTranslations, options.locale, published), context);
              }),
            );
          }
        }

        return Promise.all(
          docs.map((doc: Record<string, unknown>) =>
            finalizeRead(overlayLocale(doc, [], options.locale, published), context),
          ),
        );
      },

      async findOne(
        filter: Record<string, unknown> & {
          // Reaches fields named like the options below, e.g. a `status` field.
          where?: Record<string, unknown>;
          locale?: string;
          availability?: FindOptions["availability"];
          status?: FindOptions["status"];
        },
        context: RuntimeContext = {},
      ) {
        const docs = await this.find(
          {
            where: {
              ...pick(filter, Object.keys(collection.fields).concat(["_id", "_status", "slug", "_sourceLocale"])),
              ...filter.where,
            },
            locale: filter.locale,
            availability: filter.availability,
            status: filter.status,
            limit: 1,
          },
          context,
        );
        return docs[0] ?? null;
      },

      async findById(
        id: string,
        options: { locale?: string; status?: FindOptions["status"] } = {},
        context: RuntimeContext = {},
      ) {
        const db = await getDb();
        const tables = await getTableRefs(slug);
        const rows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
        if (rows.length === 0) return null;

        const doc = deserializeFromDb(collection, rows[0] as Record<string, unknown>);
        const allowed = await canAccess(collection, "read", context, doc);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);
        // Without drafts every document is live, so a status filter has nothing to exclude.
        if (collection.drafts && options.status && options.status !== "any" && doc._status !== options.status)
          return null;

        const effectiveStatus = options.status ?? (collection.drafts ? "published" : "any");
        if (effectiveStatus === "published" && typeof (rows[0] as any)._published === "string") {
          try {
            const snapshot = JSON.parse((rows[0] as any)._published);
            for (const key of Object.keys(collection.fields)) {
              if (key in snapshot) doc[key] = snapshot[key];
            }
          } catch {}
        }

        let translations: Array<Record<string, unknown>> = [];
        if (tables.translations) {
          const rawTranslations = await db
            .select()
            .from(tables.translations)
            .where(eq(tables.translations._entityId, id));
          translations = rawTranslations.map((translation: Record<string, unknown>) => {
            const parsed = { ...translation };
            for (const fieldName of getTranslatableFieldNames(collection)) {
              const field = collection.fields[fieldName];
              if (isJsonField(field) && typeof parsed[fieldName] === "string") {
                try {
                  parsed[fieldName] = JSON.parse(parsed[fieldName] as string);
                } catch {}
              }
            }
            return parsed;
          });
        }

        return finalizeRead(
          overlayLocale(doc, translations, options.locale, effectiveStatus === "published" && !!collection.drafts),
          context,
        );
      },

      async create(data: Record<string, unknown>, context: RuntimeContext = {}) {
        const allowed = await canAccess(collection, "create", context);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);

        stripProtectedAuthFields(collection, data, context, "create");
        await stripUnwritableFields(collection, data, context, null);

        const db = await getDb();
        const tables = await getTableRefs(slug);
        const hookContext = getHookContext(collection, "create", context);
        const preparedInput = prepareIncomingData(collection, data, undefined);

        if (collection.auth && typeof preparedInput.password === "string" && preparedInput.password) {
          if (!context._system && preparedInput.password.length < MIN_PASSWORD_LENGTH) {
            throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
          }
          preparedInput.password = await hashPassword(preparedInput.password);
        }

        const transformedInput = collection.hooks?.beforeCreate
          ? await collection.hooks.beforeCreate(preparedInput, hookContext)
          : preparedInput;
        const credentialHash = takeCredentialHash(collection, transformedInput);

        const createdAt = now();
        const docId = typeof data._id === "string" ? String(data._id) : nanoid();
        const docValues: Record<string, unknown> = {
          _id: docId,
          ...serializeForDb(collection, transformedInput),
        };
        // Admin-created accounts: an admin vouched for the address, so SSO may link to it.
        if (isAdminAuthCollection(collection) && tables.main._authEmailVerified) docValues._authEmailVerified = true;

        if (collection.drafts) {
          const status = data._status === "published" ? "published" : getDefaultStatus(collection);
          docValues._status = status;
          if (status === "published") docValues._publishedAt = createdAt;
        }
        if (tables.translations) docValues._sourceLocale = resolveSourceLocale(data._sourceLocale);
        if (collection.timestamps !== false) {
          docValues._createdAt = createdAt;
          docValues._updatedAt = createdAt;
        }

        await db.insert(tables.main).values(docValues);
        if (credentialHash) await setCredentialPassword(docId, credentialHash);

        if (collection.versions && tables.versions) {
          await db.insert(tables.versions).values({
            _id: nanoid(),
            _docId: docId,
            _version: 1,
            _snapshot: JSON.stringify({
              ...transformedInput,
              _status: docValues._status,
              ...(tables.translations ? { _sourceLocale: docValues._sourceLocale } : {}),
            }),
            _createdAt: createdAt,
          });
        }

        const result = await this.findById(docId, {}, context);
        await collection.hooks?.afterCreate?.(result!, hookContext);
        auditContent("content.create", slug, docId, context);
        if (!context._skipSearch) syncSearch(config, collection, docId);
        dispatchWebhooks(config, "create", slug, result!, context.user);
        return result!;
      },

      // Create many documents sequentially (avoids DB write contention). Runs the
      // full per-document path — hooks, versions, search, audit, webhooks.
      async createMany(items: Array<Record<string, unknown>>, context: RuntimeContext = {}) {
        const created: Record<string, unknown>[] = [];
        for (const item of items) created.push(await this.create(item, context));
        return created;
      },

      // Upsert by _id: update when a row with data._id already exists, else create.
      // Pairs with create()'s caller-supplied _id to make imports idempotent
      // (re-runnable) without a wipe-first step.
      async upsert(data: Record<string, unknown>, context: RuntimeContext = {}) {
        const id = typeof data._id === "string" && data._id ? data._id : undefined;
        if (id) {
          const db = await getDb();
          const tables = await getTableRefs(slug);
          const existing = await db
            .select({ _id: tables.main._id })
            .from(tables.main)
            .where(eq(tables.main._id, id))
            .limit(1);
          if (existing.length) {
            const { _id: _ignored, ...rest } = data;
            return this.update(id, rest, context);
          }
        }
        return this.create(data, context);
      },

      async update(id: string, data: Record<string, unknown>, context: RuntimeContext = {}) {
        const db = await getDb();
        const tables = await getTableRefs(slug);
        const existingRows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
        if (existingRows.length === 0) throw new Error(`${collection.labels.singular} not found.`);

        const existing = deserializeFromDb(collection, existingRows[0] as Record<string, unknown>);
        const allowed = await canAccess(collection, "update", context, existing);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);

        stripProtectedAuthFields(collection, data, context, "update", existing);
        await stripUnwritableFields(collection, data, context, existing);

        const hookContext = getHookContext(collection, "update", context);
        const preparedInput = prepareIncomingData(collection, data, undefined, existing);

        if (collection.auth && typeof preparedInput.password === "string" && preparedInput.password) {
          if (!context._system && preparedInput.password.length < MIN_PASSWORD_LENGTH) {
            throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
          }
          preparedInput.password = await hashPassword(preparedInput.password);
        }

        const transformedInput = collection.hooks?.beforeUpdate
          ? await collection.hooks.beforeUpdate(preparedInput, existing, hookContext)
          : preparedInput;
        const credentialHash = takeCredentialHash(collection, transformedInput);

        if (collection.drafts && existing._status === "published" && !(existingRows[0] as any)._published) {
          const snapshot: Record<string, unknown> = {};
          for (const fieldName of Object.keys(collection.fields)) {
            if (existing[fieldName] !== undefined) snapshot[fieldName] = existing[fieldName];
          }
          await db
            .update(tables.main)
            .set({ _published: JSON.stringify(snapshot) })
            .where(eq(tables.main._id, id));
        }

        const updateValues: Record<string, unknown> = {
          ...serializeForDb(collection, transformedInput),
        };
        if (collection.timestamps !== false) {
          updateValues._updatedAt = now();
        }
        if (tables.translations && data._sourceLocale !== undefined) {
          const nextSource = resolveSourceLocale(data._sourceLocale);
          if (nextSource !== sourceLocaleOf(existing)) {
            // The base row would then claim a language that a translation row
            // already holds — two texts for one locale. Make the editor pick.
            const clash = await db
              .select({ _id: tables.translations._id })
              .from(tables.translations)
              .where(and(eq(tables.translations._entityId, id), eq(tables.translations._languageCode, nextSource)))
              .limit(1);
            if (clash.length > 0) {
              throw new Error(`Delete the "${nextSource}" translation before making it the content language.`);
            }
            updateValues._sourceLocale = nextSource;
          }
        }

        // Guarded live via WHERE, not the stale `existing.role` — a role promoted after this
        // row was read but before this statement runs must still be protected.
        const writesNonAdminRole =
          collection.auth &&
          collection.fields.role &&
          transformedInput.role !== undefined &&
          transformedInput.role !== "admin";
        if (__testHooks.beforeRoleWrite) await __testHooks.beforeRoleWrite();
        if (writesNonAdminRole) {
          const applied = await db
            .update(tables.main)
            .set(updateValues)
            .where(and(eq(tables.main._id, id), or(ne(tables.main.role, "admin"), anotherAdminExists(tables.main, id))))
            .returning({ _id: tables.main._id });
          if (applied.length === 0) throw new Error("Cannot demote the last remaining admin.");
        } else {
          await db.update(tables.main).set(updateValues).where(eq(tables.main._id, id));
        }
        if (credentialHash) {
          await setCredentialPassword(id, credentialHash);
          await revokeUserSessions(id);
        }

        if (collection.versions && tables.versions) {
          const versionRows = await db
            .select({ maxVersion: sql<number>`coalesce(max(_version), 0)` })
            .from(tables.versions)
            .where(eq(tables.versions._docId, id));
          const nextVersion = Number(versionRows[0]?.maxVersion ?? 0) + 1;
          const maxVersions = collection.versions.max;

          await db.insert(tables.versions).values({
            _id: nanoid(),
            _docId: id,
            _version: nextVersion,
            _snapshot: JSON.stringify({ ...existing, ...transformedInput }),
            _createdAt: now(),
          });

          if (maxVersions) {
            const allVersions = await db
              .select()
              .from(tables.versions)
              .where(eq(tables.versions._docId, id))
              .orderBy(desc(tables.versions._version));
            const toDelete = allVersions.slice(maxVersions);
            for (const version of toDelete) {
              await db.delete(tables.versions).where(eq(tables.versions._id, (version as any)._id));
            }
          }
        }

        const result = await this.findById(id, { status: "any" }, context);
        await collection.hooks?.afterUpdate?.(result!, hookContext);
        auditContent("content.update", slug, id, context);
        syncSearch(config, collection, id);
        dispatchWebhooks(config, "update", slug, result!, context.user);
        return result!;
      },

      /** Returns true if a row was actually removed (false if not found, or blocked as the last admin). */
      async delete(id: string, context: RuntimeContext = {}): Promise<boolean> {
        const db = await getDb();
        const tables = await getTableRefs(slug);
        const existingRows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
        if (existingRows.length === 0) return false;

        const existing = deserializeFromDb(collection, existingRows[0] as Record<string, unknown>);
        const allowed = await canAccess(collection, "delete", context, existing);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);

        const hookContext = getHookContext(collection, "delete", context);
        await collection.hooks?.beforeDelete?.(existing, hookContext);

        // Guarded atomically: removed only if it isn't the sole admin.
        if (collection.auth && collection.fields.role) {
          const removed = await db
            .delete(tables.main)
            .where(and(eq(tables.main._id, id), or(ne(tables.main.role, "admin"), anotherAdminExists(tables.main, id))))
            .returning({ _id: tables.main._id });
          if (removed.length === 0) {
            if (existing.role === "admin") throw new Error("Cannot delete the last remaining admin.");
            return false; // concurrently removed
          }
        } else {
          await db.delete(tables.main).where(eq(tables.main._id, id));
        }
        if (tables.translations) await db.delete(tables.translations).where(eq(tables.translations._entityId, id));
        if (tables.versions) await db.delete(tables.versions).where(eq(tables.versions._docId, id));
        if (isAdminAuthCollection(collection)) await deleteUserAuthData(id);
        // Collaboration rows outlive their document otherwise, and an orphaned
        // review row still counts towards the "Needs you" badge.
        await removeCollaborationFor(slug, id);

        await collection.hooks?.afterDelete?.(existing, hookContext);
        auditContent("content.delete", slug, id, context);
        removeSearch(config, collection, id);
        // `existing` is the raw row; every other event dispatches the stripped findById result.
        dispatchWebhooks(config, "delete", slug, stripSensitiveFields(existing), context.user);
        return true;
      },

      /**
       * Delete every document matching `filter` (same shape as `find`'s `where`;
       * empty filter clears the whole collection), along with their translation,
       * version and search-index rows. Returns the number of documents removed.
       *
       * Bulk path by design — per-document `beforeDelete`/`afterDelete` hooks and
       * webhooks are NOT fired unless the collection defines delete hooks, in
       * which case it falls back to the per-document `delete()` path. Intended for
       * migrations/admin bulk actions; use `delete(id)` when you need full side
       * effects on a single document.
       */
      async deleteMany(filter: Record<string, unknown> = {}, context: RuntimeContext = {}) {
        const allowed = await canAccess(collection, "delete", context);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);

        const db = await getDb();
        const tables = await getTableRefs(slug);

        const { conditions } = buildWhereConditions(collection, tables, filter, { system: context._system });
        let idQuery = db.select({ _id: tables.main._id }).from(tables.main);
        if (conditions.length > 0) {
          idQuery = idQuery.where(conditions.length === 1 ? conditions[0] : and(...conditions)) as any;
        }
        const ids: string[] = (await idQuery).map((row: { _id: string }) => String(row._id));
        if (ids.length === 0) return 0;

        const isAuthWithRole = !!(collection.auth && collection.fields.role);

        // Non-authoritative early error for the common case — the real guard is per-row below.
        if (isAuthWithRole) {
          let adminsInSet = 0;
          for (let i = 0; i < ids.length; i += 200) {
            const chunk = ids.slice(i, i + 200);
            const rows = await db
              .select({ _id: tables.main._id })
              .from(tables.main)
              .where(and(eq(tables.main.role, "admin"), inArray(tables.main._id, chunk)));
            adminsInSet += rows.length;
          }
          if (adminsInSet > 0 && (await countAdmins(db, tables.main)) - adminsInSet < 1) {
            throw new Error("Cannot delete the last remaining admin.");
          }
        }

        // Per-document path when delete hooks must run — this.delete() already carries the guard.
        if (collection.hooks?.beforeDelete || collection.hooks?.afterDelete) {
          let deleted = 0;
          for (const id of ids) if (await this.delete(id, context)) deleted++;
          return deleted;
        }

        let deletedIds: string[];
        if (isAuthWithRole) {
          // Every row goes through the same live-checked guard — no admin/non-admin bucketing,
          // or a row promoted after `ids` was built would bulk-delete unconditionally.
          deletedIds = [];
          for (const id of ids) {
            const removed = await db
              .delete(tables.main)
              .where(
                and(eq(tables.main._id, id), or(ne(tables.main.role, "admin"), anotherAdminExists(tables.main, id))),
              )
              .returning({ _id: tables.main._id });
            if (removed.length > 0) deletedIds.push(id);
          }
          for (const id of deletedIds) {
            if (tables.translations) await db.delete(tables.translations).where(eq(tables.translations._entityId, id));
            if (tables.versions) await db.delete(tables.versions).where(eq(tables.versions._docId, id));
            if (isAdminAuthCollection(collection)) await deleteUserAuthData(id);
          }
        } else {
          const CHUNK = 200; // stay well under SQLite's bound-variable limit
          for (let i = 0; i < ids.length; i += CHUNK) {
            const chunk = ids.slice(i, i + CHUNK);
            if (tables.translations)
              await db.delete(tables.translations).where(inArray(tables.translations._entityId, chunk));
            if (tables.versions) await db.delete(tables.versions).where(inArray(tables.versions._docId, chunk));
            await db.delete(tables.main).where(inArray(tables.main._id, chunk));
            if (isAdminAuthCollection(collection)) for (const id of chunk) await deleteUserAuthData(id);
          }
          deletedIds = ids;
        }

        if (!context._skipSearch) for (const id of deletedIds) removeSearch(config, collection, id);
        auditContent("content.deleteMany", slug, `${deletedIds.length} document(s)`, context);
        void context.cache?.invalidate({ tags: [slug] });
        return deletedIds.length;
      },

      async publish(id: string, context: RuntimeContext = {}) {
        if (!collection.drafts) throw new Error(`${collection.labels.singular} does not support draft status.`);

        const db = await getDb();
        const tables = await getTableRefs(slug);
        const existingRows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
        if (existingRows.length === 0) throw new Error(`${collection.labels.singular} not found.`);

        const existing = deserializeFromDb(collection, existingRows[0] as Record<string, unknown>);
        const allowed = await canAccess(collection, "publish", context, existing);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);

        const hookContext = getHookContext(collection, "publish", context);
        if (collection.hooks?.beforePublish) {
          await collection.hooks.beforePublish(existing, hookContext);
        }

        const timestamp = now();
        // A pending end date survives publishing, whether the publish comes from
        // the schedule cron or an editor publishing new edits
        const unpublishAt =
          typeof existing._unpublishAt === "string" && existing._unpublishAt > timestamp ? existing._unpublishAt : null;
        const updateValues: Record<string, unknown> = {
          _status: "published",
          _publishedAt: timestamp,
          _publishAt: null,
          _unpublishAt: unpublishAt,
          _published: null,
        };
        if (collection.timestamps !== false) updateValues._updatedAt = timestamp;
        await db.update(tables.main).set(updateValues).where(eq(tables.main._id, id));

        const result = await this.findById(id, { status: "any" }, context);
        await collection.hooks?.afterPublish?.(result!, hookContext);
        auditContent("content.publish", slug, id, context);
        syncSearch(config, collection, id);
        dispatchWebhooks(config, "publish", slug, result!, context.user);
        return result!;
      },

      async unpublish(id: string, context: RuntimeContext = {}) {
        if (!collection.drafts) throw new Error(`${collection.labels.singular} does not support draft status.`);

        const db = await getDb();
        const tables = await getTableRefs(slug);
        const existingRows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
        if (existingRows.length === 0) throw new Error(`${collection.labels.singular} not found.`);

        const existing = deserializeFromDb(collection, existingRows[0] as Record<string, unknown>);
        const allowed = await canAccess(collection, "publish", context, existing);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);
        const hookContext = getHookContext(collection, "unpublish", context);
        if (collection.hooks?.beforeUnpublish) {
          await collection.hooks.beforeUnpublish(existing, hookContext);
        }

        const updateValues: Record<string, unknown> = {
          _status: "draft",
          _publishedAt: null,
          _publishAt: null,
          _unpublishAt: null,
          _published: null,
        };
        if (collection.timestamps !== false) updateValues._updatedAt = now();
        await db.update(tables.main).set(updateValues).where(eq(tables.main._id, id));

        const result = (await this.findById(id, { status: "any" }, context))!;
        await collection.hooks?.afterUnpublish?.(result, hookContext);
        auditContent("content.unpublish", slug, id, context);
        removeSearch(config, collection, id);
        dispatchWebhooks(config, "unpublish", slug, result, context.user);
        return result;
      },

      async schedule(id: string, publishAt: string, unpublishAt?: string | null, context: RuntimeContext = {}) {
        if (!collection.drafts) throw new Error(`${collection.labels.singular} does not support draft status.`);

        const db = await getDb();
        const tables = await getTableRefs(slug);
        const existingRows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
        if (existingRows.length === 0) throw new Error(`${collection.labels.singular} not found.`);

        const existing = deserializeFromDb(collection, existingRows[0] as Record<string, unknown>);
        const scheduleAllowed = await canAccess(collection, "schedule", context, existing);
        const publishAllowed = collection.access?.schedule
          ? scheduleAllowed
          : await canAccess(collection, "publish", context, existing);
        if (!scheduleAllowed && !publishAllowed) throw new Error(`Access denied for ${collection.slug}.`);

        const hookContext = getHookContext(collection, "schedule", context);
        if (collection.hooks?.beforeSchedule) {
          await collection.hooks.beforeSchedule(existing, hookContext);
        }

        const updateValues: Record<string, unknown> = {
          _status: "scheduled",
          _publishAt: publishAt,
          _unpublishAt: unpublishAt ?? null,
        };
        if (collection.timestamps !== false) updateValues._updatedAt = now();
        await db.update(tables.main).set(updateValues).where(eq(tables.main._id, id));

        const result = (await this.findById(id, { status: "any" }, context))!;
        await collection.hooks?.afterSchedule?.(result, hookContext);
        auditContent("content.schedule", slug, id, context);
        removeSearch(config, collection, id);
        return result;
      },

      async discardDraft(id: string, context: RuntimeContext = {}) {
        if (!collection.drafts) throw new Error(`${collection.labels.singular} does not support draft status.`);

        const db = await getDb();
        const tables = await getTableRefs(slug);
        const existingRows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
        if (existingRows.length === 0) throw new Error(`${collection.labels.singular} not found.`);

        const existing = deserializeFromDb(collection, existingRows[0] as Record<string, unknown>);
        const allowed = await canAccess(collection, "update", context, existing);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);

        const rawPublished = (existingRows[0] as any)._published;
        if (!rawPublished) return (await this.findById(id, { status: "any" }, context))!;

        const snapshot = JSON.parse(rawPublished);
        const restoreValues: Record<string, unknown> = { _published: null };
        for (const [fieldName, field] of Object.entries(collection.fields)) {
          if (fieldName in snapshot) {
            restoreValues[fieldName] =
              isJsonField(field) && snapshot[fieldName] !== null
                ? JSON.stringify(snapshot[fieldName])
                : snapshot[fieldName];
          }
        }

        await db.update(tables.main).set(restoreValues).where(eq(tables.main._id, id));
        return (await this.findById(id, { status: "any" }, context))!;
      },

      async count(filter: Omit<FindOptions, "limit" | "offset" | "sort"> = {}, context: RuntimeContext = {}) {
        const db = await getDb();
        const tables = await getTableRefs(slug);
        const status = filter.status ?? (collection.drafts ? "published" : "any");
        const published = status === "published" && !!collection.drafts;
        const readValue = (key: string) => (published ? publishedValue(collection, tables, key) : tables.main[key]);

        const where = buildWhereConditions(collection, tables, filter.where, {
          locale: filter.locale,
          system: context._system,
          published,
        });
        const conditions: any[] = [...where.conditions];
        if (status !== "any" && collection.drafts) {
          conditions.unshift(statusCondition(tables, status, where.byCandidates));
        }
        const availability = availabilityCondition(tables, filter, published);
        if (availability) conditions.push(availability);
        if (filter.search?.trim()) {
          const searchTerm = `%${filter.search.trim().toLowerCase()}%`;
          const searchableTypes = new Set(["text", "slug", "email", "select"]);
          const searchConditions = Object.entries(collection.fields)
            .filter(([, field]) => searchableTypes.has(field.type))
            .filter(([name]) => name in tables.main)
            .map(([name]) => like(sql`lower(${readValue(name)})`, searchTerm));
          if (searchConditions.length > 0) {
            conditions.push(or(...searchConditions)!);
          }
        }

        if (hasReadRule(collection) && !context._system) {
          let rowsQuery = db.select().from(tables.main);
          if (conditions.length > 0) {
            rowsQuery = rowsQuery.where(conditions.length === 1 ? conditions[0] : and(...conditions)) as any;
          }
          const rows = await rowsQuery;
          const docs = await filterReadableDocs(
            rows.map((row: Record<string, unknown>) => applyPublishedSnapshot(row, status)),
            context,
          );
          return docs.length;
        }

        let query = db.select({ total: sql<number>`count(*)` }).from(tables.main);
        if (conditions.length > 0) {
          query = query.where(conditions.length === 1 ? conditions[0] : and(...conditions)) as any;
        }

        const result = await query;
        return Number((result[0] as any)?.total ?? 0);
      },

      async versions(id: string, context: RuntimeContext = {}) {
        await assertReadable(id, context);
        const tables = await getTableRefs(slug);
        if (!tables.versions) return [];
        const db = await getDb();
        const rows = await db
          .select()
          .from(tables.versions)
          .where(eq(tables.versions._docId, id))
          .orderBy(desc(tables.versions._version));
        return rows.map((row: Record<string, unknown>) => {
          const snapshot = typeof row._snapshot === "string" ? JSON.parse(row._snapshot) : row._snapshot;
          return {
            version: row._version as number,
            createdAt: row._createdAt as string,
            // Snapshots come from the raw row, so they carry the password hash.
            snapshot: snapshot && typeof snapshot === "object" ? stripSensitiveFields(snapshot) : snapshot,
          };
        });
      },

      async restore(id: string, versionNumber: number, context: RuntimeContext = {}) {
        const versionList = await this.versions(id);
        const version = versionList.find((entry: { version: number }) => entry.version === versionNumber);
        if (!version) throw new Error(`Version ${versionNumber} not found.`);
        return this.update(id, version.snapshot, context);
      },

      async getTranslations(id: string, context: RuntimeContext = {}) {
        await assertReadable(id, context);
        const tables = await getTableRefs(slug);
        if (!tables.translations) return {};
        const db = await getDb();
        const rows = await db.select().from(tables.translations).where(eq(tables.translations._entityId, id));

        const result: Record<string, Record<string, unknown>> = {};
        for (const row of rows) {
          const translation = row as Record<string, unknown>;
          const locale = String(translation._languageCode);
          const values: Record<string, unknown> = {};

          for (const fieldName of getTranslatableFieldNames(collection)) {
            const field = collection.fields[fieldName];
            let value = translation[fieldName];
            if (isJsonField(field) && typeof value === "string") {
              try {
                value = JSON.parse(value);
              } catch {}
            }
            values[fieldName] = value;
          }

          result[locale] = values;
        }

        return result;
      },

      async upsertTranslation(id: string, locale: string, data: Record<string, unknown>, context: RuntimeContext = {}) {
        const db = await getDb();
        const tables = await getTableRefs(slug);
        if (!tables.translations) throw new Error(`Collection "${slug}" does not support translations.`);

        const existingRows = await db.select().from(tables.main).where(eq(tables.main._id, id)).limit(1);
        if (existingRows.length === 0) throw new Error(`${collection.labels.singular} not found.`);

        const existing = deserializeFromDb(collection, existingRows[0] as Record<string, unknown>);
        const allowed = await canAccess(collection, "update", context, existing);
        if (!allowed) throw new Error(`Access denied for ${collection.slug}.`);
        if (locale === sourceLocaleOf(existing)) {
          throw new Error(`"${locale}" is this document's content language — edit the document itself.`);
        }

        const translatableFields = getTranslatableFieldNames(collection);
        const translatedValues = prepareIncomingData(collection, data, locale, existing);
        // An empty field falls back to the original rather than overriding it with nothing.
        const filtered = Object.fromEntries(
          Object.entries(pick(translatedValues, translatableFields)).map(([key, value]) => [
            key,
            data[key] === null || value === "" || isEmptyDocument(value) ? null : value,
          ]),
        );

        const hookContext = getHookContext(collection, "update", context);
        const transformedFiltered = collection.hooks?.beforeUpsertTranslation
          ? await collection.hooks.beforeUpsertTranslation(filtered, locale, existing, hookContext)
          : filtered;
        const serialized: Record<string, unknown> = {
          ...serializeForDb(collection, transformedFiltered),
          _updatedAt: now(),
          _sourceHash: translatableHash(collection, existing),
        };

        const existingTranslation = await translationRow(id, locale);
        const publishNow = data._status === "published";
        if (collection.drafts) {
          if (publishNow) {
            serialized._status = "published";
            serialized._published = null;
          } else if (!existingTranslation) {
            serialized._status = "draft";
          } else if (existingTranslation._status === "published" && !existingTranslation._published) {
            // Same as documents: the live text is parked so draft edits stay off the site.
            serialized._published = JSON.stringify(translationValues(existingTranslation));
          }
        }

        // Before publish hook
        const publishHookContext = getHookContext(collection, "publish", context);
        if (collection.drafts && publishNow) {
          // The translation about to be published: its current text plus the new changes
          const current = (await this.findById(id, { locale, status: "any" }, context))!;
          const incoming = Object.entries(transformedFiltered).map(([key, value]) => [key, value ?? existing[key]]);
          await collection.hooks?.beforePublish?.({ ...current, ...Object.fromEntries(incoming) }, publishHookContext);
        }

        if (existingTranslation) {
          await db
            .update(tables.translations)
            .set(serialized)
            .where(and(eq(tables.translations._entityId, id), eq(tables.translations._languageCode, locale)));
        } else {
          await db.insert(tables.translations).values({
            _id: nanoid(),
            _entityId: id,
            _languageCode: locale,
            ...serialized,
          });
        }

        if (collection.timestamps !== false) {
          await db.update(tables.main).set({ _updatedAt: now() }).where(eq(tables.main._id, id));
        }

        if (collection.versions && tables.versions) {
          const versionRows = await db
            .select({ maxVersion: sql<number>`coalesce(max(_version), 0)` })
            .from(tables.versions)
            .where(eq(tables.versions._docId, id));
          const nextVersion = Number(versionRows[0]?.maxVersion ?? 0) + 1;
          await db.insert(tables.versions).values({
            _id: nanoid(),
            _docId: id,
            _version: nextVersion,
            _snapshot: JSON.stringify({ ...existing, _translations: { [locale]: filtered } }),
            _createdAt: now(),
          });
        }

        const result = (await this.findById(id, { locale, status: "any" }, context))!;
        if (collection.drafts && publishNow) await collection.hooks?.afterPublish?.(result, publishHookContext);
        if (publishNow) auditContent("content.publish", slug, id, context);
        syncSearch(config, collection, id);
        return result;
      },

      async publishTranslation(id: string, locale: string, context: RuntimeContext = {}) {
        if (!collection.drafts) throw new Error(`${collection.labels.singular} does not support draft status.`);
        const { db, tables } = await translationAccess(id, locale, "publish", context);
        const hookContext = getHookContext(collection, "publish", context);
        await collection.hooks?.beforePublish?.(
          (await this.findById(id, { locale, status: "any" }, context))!,
          hookContext,
        );
        await db
          .update(tables.translations)
          .set({ _status: "published", _published: null, _updatedAt: now() })
          .where(and(eq(tables.translations._entityId, id), eq(tables.translations._languageCode, locale)));
        const result = (await this.findById(id, { locale, status: "any" }, context))!;
        await collection.hooks?.afterPublish?.(result, hookContext);
        auditContent("content.publish", slug, id, context);
        syncSearch(config, collection, id);
        return result;
      },

      async unpublishTranslation(id: string, locale: string, context: RuntimeContext = {}) {
        if (!collection.drafts) throw new Error(`${collection.labels.singular} does not support draft status.`);
        const { db, tables } = await translationAccess(id, locale, "publish", context);
        await db
          .update(tables.translations)
          .set({ _status: "draft", _published: null, _updatedAt: now() })
          .where(and(eq(tables.translations._entityId, id), eq(tables.translations._languageCode, locale)));
        auditContent("content.unpublish", slug, id, context);
        syncSearch(config, collection, id);
        return (await this.findById(id, { locale, status: "any" }, context))!;
      },

      async discardTranslationDraft(id: string, locale: string, context: RuntimeContext = {}) {
        if (!collection.drafts) throw new Error(`${collection.labels.singular} does not support draft status.`);
        const { db, tables, row } = await translationAccess(id, locale, "update", context);
        if (typeof row._published === "string") {
          const snapshot = JSON.parse(row._published);
          const restore: Record<string, unknown> = { _published: null };
          for (const name of getTranslatableFieldNames(collection)) {
            if (!(name in snapshot)) continue;
            const value = snapshot[name];
            restore[name] = isJsonField(collection.fields[name]) && value !== null ? JSON.stringify(value) : value;
          }
          await db
            .update(tables.translations)
            .set(restore)
            .where(and(eq(tables.translations._entityId, id), eq(tables.translations._languageCode, locale)));
        }
        return (await this.findById(id, { locale, status: "any" }, context))!;
      },

      /** Confirms a translation still matches the original, clearing its outdated flag without changing content. */
      async markTranslationCurrent(id: string, locale: string, context: RuntimeContext = {}) {
        const { db, tables, existing } = await translationAccess(id, locale, "update", context);
        await db
          .update(tables.translations)
          .set({ _sourceHash: translatableHash(collection, existing) })
          .where(and(eq(tables.translations._entityId, id), eq(tables.translations._languageCode, locale)));
        return (await this.findById(id, { locale, status: "any" }, context))!;
      },

      async deleteTranslation(id: string, locale: string, context: RuntimeContext = {}): Promise<boolean> {
        const { db, tables } = await translationAccess(id, locale, "update", context);
        await db
          .delete(tables.translations)
          .where(and(eq(tables.translations._entityId, id), eq(tables.translations._languageCode, locale)));
        if (collection.timestamps !== false) {
          await db.update(tables.main).set({ _updatedAt: now() }).where(eq(tables.main._id, id));
        }
        auditContent("content.update", slug, id, context);
        syncSearch(config, collection, id);
        return true;
      },
    };
  };

  const defaultLocale = config.locales?.default ?? null;
  // A read in a locale the document lacks falls back to its own language, and so does its route.
  const routeLocale = (doc: Record<string, unknown>): string | null => {
    const available = Array.isArray(doc._availableLocales) ? (doc._availableLocales as string[]) : null;
    const requested = typeof doc._locale === "string" ? doc._locale : null;
    if (requested && (!available || available.includes(requested))) return requested;
    return (typeof doc._sourceLocale === "string" ? doc._sourceLocale : requested) ?? defaultLocale;
  };

  const collectionApiEntries = Object.keys(collectionMap).map((slug) => [slug, createCollectionApi(slug)]);

  return {
    ...Object.fromEntries(collectionApiEntries),
    meta: {
      getCollections: () =>
        config.collections.map((collection) => ({
          slug: collection.slug,
          labels: collection.labels,
          pathPrefix: collection.pathPrefix,
          drafts: !!collection.drafts,
          versions: collection.versions?.max ?? 0,
        })),
      getFields: (slug: string) => ensureCollection(config, slug).fields,
      getCollection: (slug: string) => ensureCollection(config, slug),
      /** Path from the document alone. Without the parent pages: `resolveRoute` includes them. */
      getRouteForDocument: (slug: string, doc: Record<string, unknown>, locale?: string | null) =>
        documentRoute(ensureCollection(config, slug), doc, locale ?? routeLocale(doc), defaultLocale),
      /** Public path of a document, including its parent pages when the collection has a `parentField`. */
      resolveRoute: (
        slug: string,
        doc: Record<string, unknown>,
        options: Omit<DocumentRouteOptions, "defaultLocale"> = {},
      ) =>
        resolveDocumentRoute(ensureCollection(config, slug), doc, {
          ...options,
          locale: options.locale ?? routeLocale(doc),
          defaultLocale,
        }),
      getConfig: () => config,
      getLocales: () => config.locales,
      isTranslatableField: (slug: string, fieldName: string) => {
        const collection = ensureCollection(config, slug);
        const field = collection.fields[fieldName];
        // Same rule as storage (`getTranslatableFieldNames`): a field marked translatable is, whatever its type.
        return !!field?.translatable;
      },
    },
    scheduled: {
      async processPublishing(cache?: { invalidate: (opts: { tags: string[] }) => void | Promise<void> }) {
        const db = await getDb();
        const timestamp = now();
        let published = 0;
        let unpublished = 0;

        for (const collection of config.collections) {
          if (!collection.drafts) continue;

          const tables = await getTableRefs(collection.slug);
          const collectionApiInstance = createCollectionApi(collection.slug);
          const ctx: RuntimeContext = { cache, _system: true };

          const toPublish = await db
            .select()
            .from(tables.main)
            .where(and(eq(tables.main._status, "scheduled"), lte(tables.main._publishAt, timestamp)));

          // Claim each document before publishing: when two schedulers overlap (e.g. old and new
          // container during a deploy), only one claim matches, so hooks and webhooks fire once.
          for (const row of toPublish) {
            const id = String((row as Record<string, unknown>)._id);
            const publishAt = (row as Record<string, unknown>)._publishAt as string;
            const claimed = await db
              .update(tables.main)
              .set({ _publishAt: null })
              .where(
                and(
                  eq(tables.main._id, id),
                  eq(tables.main._status, "scheduled"),
                  eq(tables.main._publishAt, publishAt),
                ),
              )
              .returning({ _id: tables.main._id });
            if (claimed.length === 0) continue;
            try {
              await collectionApiInstance.publish(id, ctx);
            } catch (error) {
              await db.update(tables.main).set({ _publishAt: publishAt }).where(eq(tables.main._id, id));
              throw error;
            }
            published++;
          }

          const toUnpublish = await db
            .select()
            .from(tables.main)
            .where(
              and(
                eq(tables.main._status, "published"),
                sql`${tables.main._unpublishAt} IS NOT NULL`,
                lte(tables.main._unpublishAt, timestamp),
              ),
            );

          for (const row of toUnpublish) {
            const id = String((row as Record<string, unknown>)._id);
            const unpublishAt = (row as Record<string, unknown>)._unpublishAt as string;
            const claimed = await db
              .update(tables.main)
              .set({ _unpublishAt: null })
              .where(
                and(
                  eq(tables.main._id, id),
                  eq(tables.main._status, "published"),
                  eq(tables.main._unpublishAt, unpublishAt),
                ),
              )
              .returning({ _id: tables.main._id });
            if (claimed.length === 0) continue;
            try {
              await collectionApiInstance.unpublish(id, ctx);
            } catch (error) {
              await db.update(tables.main).set({ _unpublishAt: unpublishAt }).where(eq(tables.main._id, id));
              throw error;
            }
            unpublished++;
          }
        }

        return { published, unpublished };
      },
    },
    tasks: {
      enqueue: (type: string, payload?: unknown, options?: EnqueueTaskOptions) => enqueueTask(type, payload, options),
      drain: (limit?: number) => drainTasks(config, limit),
      tick: () => tickSchedules(config),
      prune: (olderThanMs?: number) => pruneTasks(olderThanMs),
    },
  };
};

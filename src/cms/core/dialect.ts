import type { SQL } from "drizzle-orm";

import type { CMSConfig, DatabaseDialect } from "./define";
import { getSchema } from "./schema";

export const configDialect = (config: Pick<CMSConfig, "database">): DatabaseDialect =>
  config.database?.dialect === "postgres" ? "postgres" : "sqlite";

/** The dialect the generated schema was built for; every raw SQL fragment follows it. */
export const getDialect = (): DatabaseDialect => (getSchema().dialect === "postgres" ? "postgres" : "sqlite");

export const isPostgres = () => getDialect() === "postgres";

// Drizzle's SQLite drivers (better-sqlite3, D1) run raw statements with run()/all();
// its Postgres drivers have execute(), which resolves to rows (postgres-js) or { rows } (PGlite).
export const executeSql = async (db: any, query: SQL): Promise<void> => {
  if (isPostgres()) await db.execute(query);
  else await db.run(query);
};

export const selectSql = async <T = Record<string, unknown>>(db: any, query: SQL): Promise<T[]> => {
  if (!isPostgres()) return (await db.all(query)) as T[];
  const result = await db.execute(query);
  return (Array.isArray(result) ? result : result.rows) as T[];
};

/** Error text of a unique/primary-key violation in either dialect. */
export const isUniqueViolation = (error: unknown) =>
  /UNIQUE|PRIMARY KEY|duplicate key|23505/i.test(
    error instanceof Error ? `${error.message} ${(error as { code?: string }).code ?? ""}` : String(error),
  );

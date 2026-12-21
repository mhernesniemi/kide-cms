/**
 * The database DB-backed tests run on: in-memory SQLite by default, in-process Postgres
 * (PGlite) with KIDE_TEST_DIALECT=postgres. Each gets the matching fixture schema pushed.
 */
import { PGlite } from "@electric-sql/pglite";
import Database from "better-sqlite3";
import { pushSchema, pushSQLiteSchema } from "drizzle-kit/api";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";

export const testDialect = process.env.KIDE_TEST_DIALECT === "postgres" ? "postgres" : "sqlite";

export const generatedSchema: Record<string, any> =
  testDialect === "postgres"
    ? await import("./fixtures/project-postgres/src/cms/.generated/schema")
    : await import("./fixtures/project/src/cms/.generated/schema");

export type TestDatabase = {
  db: any;
  /** Runs raw SQL statements. */
  exec: (statement: string) => Promise<void>;
  /** Runs one raw SQL query with `?` placeholders and returns its rows. */
  query: <T = Record<string, any>>(statement: string, params?: unknown[]) => Promise<T[]>;
  close: () => Promise<void>;
};

const toPostgresPlaceholders = (statement: string) => {
  let index = 0;
  return statement.replace(/\?/g, () => `$${++index}`);
};

export async function openTestDatabase(options: { foreignKeys?: boolean } = {}): Promise<TestDatabase> {
  if (testDialect === "postgres") {
    const client = new PGlite();
    const db = drizzlePglite(client);
    const { statementsToExecute } = await pushSchema({ ...generatedSchema }, db as never);
    for (const statement of statementsToExecute) await client.exec(statement);
    return {
      db,
      exec: async (statement) => {
        await client.exec(statement);
      },
      query: async (statement, params = []) =>
        (await client.query(toPostgresPlaceholders(statement), params)).rows as never,
      close: () => client.close(),
    };
  }

  const sqlite = new Database(":memory:");
  if (options.foreignKeys) sqlite.pragma("foreign_keys = ON");
  const db = drizzleSqlite(sqlite);
  // drizzle-kit's apply() assumes a libsql driver (calls .all() on DDL), so execute the
  // generated statements directly against better-sqlite3 instead.
  const { statementsToExecute } = await pushSQLiteSchema({ ...generatedSchema }, db as never);
  for (const statement of statementsToExecute) sqlite.exec(statement);
  return {
    db,
    exec: async (statement) => {
      sqlite.exec(statement);
    },
    query: async (statement, params = []) => {
      const prepared = sqlite.prepare(statement);
      if (prepared.reader) return prepared.all(...params) as never;
      prepared.run(...params);
      return [];
    },
    close: async () => {
      sqlite.close();
    },
  };
}

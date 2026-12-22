import { existsSync } from "node:fs";
import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { getMigrationsDir } from "./migrations-dir";

// Hosts such as Render, Railway and Heroku provide DATABASE_URL; CMS_DATABASE_URL wins when both are set.
export const getDatabaseUrl = (): string => {
  const url = process.env.CMS_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("Set CMS_DATABASE_URL to a postgres:// connection string.");
  return url;
};

const hasJournal = (dir: string) => existsSync(path.join(dir, "meta", "_journal.json"));

// One connection, so the session advisory lock covers the whole run: with several app
// servers booting at once only one applies migrations, the rest wait and then find none.
const withMigrationLock = async <T>(url: string, run: (sql: postgres.Sql) => Promise<T>): Promise<T> => {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`SELECT pg_advisory_lock(hashtext('kide:migrations'))`;
    return await run(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
};

const tableExists = async (sql: postgres.Sql, name: string) => {
  const [row] = await sql`SELECT to_regclass(${name}) IS NOT NULL AS present`;
  return Boolean(row?.present);
};

// Its own table, so a host app that also runs Drizzle migrations on this database keeps its own history.
const MIGRATIONS_TABLE = "__kide_migrations";
const config = { migrationsSchema: "drizzle", migrationsTable: MIGRATIONS_TABLE };

const tracksMigrations = (sql: postgres.Sql) => tableExists(sql, `drizzle.${MIGRATIONS_TABLE}`);

const createMigrationsTable = async (sql: postgres.Sql | postgres.TransactionSql) => {
  await sql`CREATE SCHEMA IF NOT EXISTS drizzle`;
  await sql`CREATE TABLE IF NOT EXISTS drizzle.__kide_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`;
};

// Kide up to 0.47.0 used Drizzle's default table: carry over the rows that are Kide's migrations.
const adoptLegacyHistory = async (sql: postgres.Sql, dir: string) => {
  if ((await tracksMigrations(sql)) || !(await tableExists(sql, "drizzle.__drizzle_migrations"))) return;
  const hashes = readMigrationFiles({ migrationsFolder: dir }).map((m) => m.hash);
  const rows = await sql<{ hash: string; created_at: string }[]>`
    SELECT hash, created_at FROM drizzle.__drizzle_migrations WHERE hash = ANY(${hashes}) ORDER BY id`;
  if (rows.length === 0) return;
  await sql.begin(async (tx) => {
    await createMigrationsTable(tx);
    for (const row of rows) {
      await tx`INSERT INTO drizzle.__kide_migrations (hash, created_at) VALUES (${row.hash}, ${row.created_at})`;
    }
  });
};

// Runtime-only (drizzle-orm, no drizzle-kit/tsx), so it can run inside a built server image.
export async function applyPostgresMigrations(dir = getMigrationsDir(), url = getDatabaseUrl()): Promise<void> {
  if (!hasJournal(dir)) {
    throw new Error(`No migrations at ${dir}. Generate them with \`pnpm db:generate\` and commit the folder.`);
  }
  await withMigrationLock(url, async (sql) => {
    await adoptLegacyHistory(sql, dir);
    if (!(await tracksMigrations(sql)) && (await tableExists(sql, "cms_users"))) {
      throw new Error(
        "Database was synced with cms:push and tracks no migrations. Once it matches the latest migration, " +
          "run `kide migrate --baseline` once to mark them applied.",
      );
    }
    await migrate(drizzle(sql), { migrationsFolder: dir, ...config });
  });
}

// For a database that predates migrations (synced with cms:push): records every migration as
// applied without running it. Only correct when the database already matches the latest one.
export async function baselinePostgresMigrations(dir = getMigrationsDir(), url = getDatabaseUrl()): Promise<number> {
  if (!hasJournal(dir)) throw new Error(`No migrations at ${dir}.`);
  const migrations = readMigrationFiles({ migrationsFolder: dir });
  return withMigrationLock(url, async (sql) => {
    await adoptLegacyHistory(sql, dir);
    if (await tracksMigrations(sql)) {
      const [row] = await sql`SELECT count(*)::int AS n FROM drizzle.__kide_migrations`;
      if (Number(row?.n) > 0) throw new Error("Database already tracks migrations; nothing to baseline.");
    }
    await sql.begin(async (tx) => {
      await createMigrationsTable(tx);
      for (const m of migrations) {
        await tx`INSERT INTO drizzle.__kide_migrations (hash, created_at) VALUES (${m.hash}, ${m.folderMillis})`;
      }
    });
    return migrations.length;
  });
}

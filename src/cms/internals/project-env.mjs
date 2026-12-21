import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseEnv } from "node:util";

/** The generator writes the dialect into the schema it emits. */
export function isPostgresProject(root = process.cwd()) {
  try {
    return readFileSync(path.join(root, "src/cms/.generated/schema.ts"), "utf8").includes(
      'export const dialect = "postgres"',
    );
  } catch {
    return false;
  }
}

// Neither `astro dev` nor plain Node scripts put .env into process.env, and a Postgres
// connection is opened outside Vite's import.meta.env. Only these keys are loaded, only for
// Postgres projects (SQLite keeps its ./data/cms.db default), and never over a set value.
const DATABASE_ENV_KEYS = ["CMS_DATABASE_URL", "DATABASE_URL", "CMS_DATABASE_POOL_SIZE", "CMS_MIGRATE_ON_BOOT"];

export function loadDatabaseEnv(root = process.cwd()) {
  if (!isPostgresProject(root)) return;
  const values = {};
  for (const file of [".env", ".env.local"]) {
    const envPath = path.join(root, file);
    if (existsSync(envPath)) Object.assign(values, parseEnv(readFileSync(envPath, "utf8")));
  }
  for (const key of DATABASE_ENV_KEYS) {
    if (!process.env[key] && values[key]) process.env[key] = values[key];
  }
}

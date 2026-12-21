import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

import { applyPostgresMigrations, getDatabaseUrl } from "./postgres-migrate";

type Database = ReturnType<typeof drizzle>;

let client: ReturnType<typeof postgres> | null = null;
let connecting: Promise<Database> | null = null;

export { getDatabaseUrl };

export const createPostgresClient = (url = getDatabaseUrl(), options: Parameters<typeof postgres>[1] = {}) =>
  postgres(url, {
    max: Number(process.env.CMS_DATABASE_POOL_SIZE) || 10,
    onnotice: () => {},
    ...options,
  });

// Like the SQLite profile, startup does no schema work unless CMS_MIGRATE_ON_BOOT=1, which
// applies the committed migrations first (`kide migrate` does the same as a deploy step).
export const getDb = (): Promise<Database> => {
  connecting ??= (async () => {
    if (/^(1|true)$/i.test(process.env.CMS_MIGRATE_ON_BOOT ?? "")) await applyPostgresMigrations();
    client = createPostgresClient();
    return drizzle(client);
  })();
  connecting.catch(() => {
    connecting = null;
  });
  return connecting;
};

export const closeDb = async () => {
  const open = client;
  client = null;
  connecting = null;
  await open?.end({ timeout: 5 });
};

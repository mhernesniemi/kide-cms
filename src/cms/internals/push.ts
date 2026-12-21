/**
 * `kide push`: syncs the database with the generated schema (`.generated/schema.ts`),
 * for additive changes without a TTY — unlike `drizzle-kit push`, which needs a terminal.
 * A column rename or drop is ambiguous; drop the table with RECREATE (data loss) or write
 * a migration instead.
 *
 *   pnpm cms:push                       # SQLite: ./data/cms.db; Postgres: CMS_DATABASE_URL
 *   RECREATE=pages pnpm cms:push --allow-data-loss
 *
 * For Cloudflare D1 projects, keep using `drizzle-kit push` / wrangler.
 */
import { loadGeneratedSchema } from "./project";

const schema = await loadGeneratedSchema();

if (schema.dialect === "postgres") {
  const { pushPostgres } = await import("./push-postgres");
  await pushPostgres(schema);
} else {
  const { pushSqlite } = await import("./push-sqlite");
  await pushSqlite(schema);
}

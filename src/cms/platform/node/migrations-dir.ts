import path from "node:path";

// The same drizzle-kit output Cloudflare D1 applies with wrangler; Node tracks it in __drizzle_migrations.
export const getMigrationsDir = () =>
  process.env.CMS_MIGRATIONS_DIR
    ? path.resolve(process.env.CMS_MIGRATIONS_DIR)
    : path.join(process.cwd(), "src", "cms", "migrations");

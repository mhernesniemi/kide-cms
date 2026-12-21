import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/cms/.generated/schema.ts",
  out: "./src/cms/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.CMS_DATABASE_URL || process.env.DATABASE_URL || "postgres://kide:kide@localhost:5432/kide",
  },
  // Kide owns the cms_* tables, so other tables in the database stay out of diffs. The search
  // index is created lazily at runtime by ensureSearchSchema() and is not in the schema either.
  tablesFilter: ["cms_!(search_index*)"],
});

import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { expect, it } from "vitest";

import config from "../../../core/__tests__/fixtures/config";
import * as generatedSchema from "../../../core/__tests__/fixtures/project/src/cms/.generated/schema";
import { configureCmsRuntime } from "../../../core/runtime";
import { initSchema } from "../../../core/schema";
import { indexDocument, search } from "../../../core/search";

it("replaces a document's search rows in one step on D1", async () => {
  const db = drizzle((env as unknown as { CMS_DB: Parameters<typeof drizzle>[0] }).CMS_DB);
  initSchema(generatedSchema as never);
  configureCmsRuntime({
    getDb: async () => db,
    storage: { putFile: async () => {}, getFile: async () => null, deleteFile: async () => {} },
  });
  const { main, translations } = generatedSchema.cmsTables.pages;
  for (const table of [main, translations]) {
    const { name, columns } = getTableConfig(table);
    await db.run(`CREATE TABLE ${name} (${columns.map((column) => `"${column.name}"`).join(", ")})`);
  }
  const page = { _id: "a", title: "Workerpage", slug: "workerpage", _status: "published" };
  await db.run(
    `INSERT INTO ${getTableConfig(main).name} (_id, title, slug, _status) VALUES ('${Object.values(page).join("','")}')`,
  );

  const pages = config.collections.find((collection) => collection.slug === "pages")!;
  await Promise.all(Array.from({ length: 5 }, () => indexDocument(pages, "a", ["en", "fi"], "en")));
  await indexDocument(pages, "a", ["en", "fi"], "en");

  expect(await db.all("SELECT locale FROM cms_search_index ORDER BY locale")).toEqual([
    { locale: "en" },
    { locale: "fi" },
  ]);
  expect(await search("workerpage", { locale: "en" })).toMatchObject([{ docId: "a", title: "Workerpage" }]);
});

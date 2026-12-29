/**
 * Site search on both dialects: FTS5 on SQLite, the LIKE/pg_trgm table on Postgres
 * (KIDE_TEST_DIALECT=postgres). Same queries, same expected hits.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { generatedSchema, openTestDatabase, type TestDatabase } from "./test-database";
import config from "./fixtures/config";
import { createCms } from "../api";
import { configureCmsRuntime, flushTasks, resetCmsRuntime } from "../runtime";
import { initSchema, resetSchema } from "../schema";
import { indexDocument, reindexAll, resetSearchSchemaCache, search } from "../search";

let database: TestDatabase;
let cms: Record<string, any>;
const ids: Record<string, string> = {};

const paragraph = (text: string) => ({
  type: "root",
  children: [{ type: "paragraph", children: [{ type: "text", value: text }] }],
});

const publishPost = async (key: string, title: string, body: string) => {
  const post = await cms.posts.create({ title, body: paragraph(body) });
  await cms.posts.publish(post._id);
  ids[key] = post._id;
};

beforeAll(async () => {
  database = await openTestDatabase();
  initSchema(generatedSchema as never);
  configureCmsRuntime({
    getDb: async () => database.db,
    storage: { putFile: async () => {}, getFile: async () => null, deleteFile: async () => {} },
  });
  resetSearchSchemaCache();
  cms = createCms(config) as Record<string, any>;

  await publishPost("hockey", "Winter sports", "Jääkiekko is the most popular sport in Finland.");
  await publishPost("sauna", "Sauna culture", "Every home has a sauna, and the löyly matters most.");
  await publishPost("percent", "Discounts", "Prices drop 50% off in January sales.");
  const draft = await cms.posts.create({ title: "Hidden sauna draft", body: paragraph("Unpublished sauna notes.") });
  ids.draft = draft._id;
  await flushTasks();
});

afterAll(async () => {
  resetCmsRuntime();
  resetSchema();
  await database.close();
});

const hitIds = (results: Array<{ docId: string }>) => results.map((result) => result.docId);

describe("search", () => {
  it("finds a word inside a compound word and marks it in the snippet", async () => {
    const results = await search("kiekko", { locale: "en" });
    expect(hitIds(results)).toEqual([ids.hockey]);
    expect(results[0].snippet).toContain("<mark>");
    expect(results[0].url).toBe(`/blog/${results[0].url.split("/").pop()}`);
  });

  it("tolerates a typo", async () => {
    expect(hitIds(await search("kieko", { locale: "en" }))).toEqual([ids.hockey]);
  });

  it("drops noise that only shares a few trigrams", async () => {
    expect(await search("kikkomaanidkssoecncru", { locale: "en" })).toEqual([]);
  });

  it("requires every term to match", async () => {
    expect(hitIds(await search("sauna löyly", { locale: "en" }))).toEqual([ids.sauna]);
    expect(await search("sauna jääkiekko", { locale: "en" })).toEqual([]);
  });

  it("treats LIKE wildcards in the query as text", async () => {
    expect(hitIds(await search("50% off", { locale: "en" }))).toEqual([ids.percent]);
    expect(await search("%%%", { locale: "en" })).toEqual([]);
  });

  it("leaves drafts out", async () => {
    expect(hitIds(await search("sauna", { locale: "en" }))).toEqual([ids.sauna]);
  });

  it("filters by collection and document", async () => {
    expect(await search("sauna", { locale: "en", collections: ["pages"] })).toEqual([]);
    expect(hitIds(await search("sauna", { locale: "en", docIds: [ids.hockey, ids.sauna] }))).toEqual([ids.sauna]);
  });

  it("indexes each locale", async () => {
    const results = await search("sauna", { collections: ["posts"] });
    expect(results.map((result) => result.locale).sort()).toEqual(["en", "fi"]);
  });

  it("sorts by title", async () => {
    const results = await search("most", { locale: "en", sort: "title" });
    expect(results.map((result) => result.title)).toEqual(["Sauna culture", "Winter sports"]);
  });

  it("removes a deleted document", async () => {
    await cms.posts.delete(ids.percent);
    await flushTasks();
    expect(await search("discounts", { locale: "en" })).toEqual([]);
  });

  it("rebuilds the index", async () => {
    const { indexed } = await reindexAll(config.collections, ["en", "fi"], "en");
    await flushTasks();
    expect(indexed).toBeGreaterThanOrEqual(3);
    expect(hitIds(await search("kiekko", { locale: "en" }))).toEqual([ids.hockey]);
  });
});

describe("published content only", () => {
  it("keeps unpublished edits of a live document out of the index", async () => {
    const post = await cms.posts.create({ title: "Live wording", body: paragraph("Original paragraph.") });
    await cms.posts.publish(post._id);
    await cms.posts.update(post._id, { title: "Embargoed wording", slug: "embargoed" });
    await flushTasks();
    expect(hitIds(await search("embargoed", { locale: "en" }))).not.toContain(post._id);
    const [hit] = await search("live wording", { locale: "en", collections: ["posts"] });
    expect(hit).toMatchObject({ docId: post._id, url: "/blog/live-wording" });

    await cms.posts.publish(post._id);
    await flushTasks();
    expect(hitIds(await search("embargoed", { locale: "en" }))).toContain(post._id);
  });

  it("does not index a translation that isn't published", async () => {
    const post = await cms.posts.create({ title: "Bilingual", body: paragraph("Text.") });
    await cms.posts.publish(post._id);
    await cms.posts.upsertTranslation(post._id, "fi", { title: "Luonnosteksti" });
    await flushTasks();
    expect(await search("luonnosteksti", { locale: "fi" })).toEqual([]);
  });
});

describe("parent pages", () => {
  it("follows a renamed or deleted parent in the addresses of the pages below it", async () => {
    const page = async (title: string, parent?: string) => {
      const created = await cms.pages.create({ title, parent });
      await cms.pages.publish(created._id);
      return created._id as string;
    };
    const top = await page("Topmost");
    const middle = await page("Middle", top);
    await page("Leafpage", middle);
    const url = async () => {
      await flushTasks();
      return (await search("leafpage", { locale: "en" }))[0]?.url;
    };
    expect(await url()).toBe("/topmost/middle/leafpage");

    await cms.pages.update(top, { slug: "renamed" });
    expect(await url()).toBe("/topmost/middle/leafpage");
    await cms.pages.publish(top);
    expect(await url()).toBe("/renamed/middle/leafpage");

    await cms.pages.delete(top);
    expect(await url()).toBe("/middle/leafpage");
  });
});

describe("overlapping index runs", () => {
  const collectionOf = (slug: string) => config.collections.find((collection) => collection.slug === slug)!;
  const indexed = async (id: string) => {
    await flushTasks();
    return database.query<{ locale: string; title: string }>(
      "SELECT locale, title FROM cms_search_index WHERE doc_id = ? ORDER BY locale",
      [id],
    );
  };
  const rowsFor = (title: string) => ["en", "fi"].map((locale) => ({ locale, title }));

  it("indexes a page once when it is published right after it is created", async () => {
    const parent = await cms.pages.create({ title: "Overlap parent" });
    await cms.pages.publish(parent._id);
    const child = await cms.pages.create({ title: "Overlap child", parent: parent._id });
    await cms.pages.publish(child._id);
    expect(await indexed(parent._id)).toEqual(rowsFor("Overlap parent"));
    expect(await indexed(child._id)).toEqual(rowsFor("Overlap child"));
  });

  it.each(["pages", "posts"])("keeps one row per language when several runs overlap in %s", async (slug) => {
    const doc = await cms[slug].create({ title: "Overlap many" });
    await cms[slug].publish(doc._id);
    await Promise.all(Array.from({ length: 5 }, () => indexDocument(collectionOf(slug), doc._id, ["en", "fi"], "en")));
    expect(await indexed(doc._id)).toEqual(rowsFor("Overlap many"));
  });

  it("ends with the newest content, not that of a slower older run", async () => {
    const parent = await cms.pages.create({ title: "Overlap slow parent" });
    await cms.pages.publish(parent._id);
    const page = await cms.pages.create({ title: "Overlap old", parent: parent._id });
    await cms.pages.publish(page._id);
    await cms.pages.update(page._id, { title: "Overlap new", parent: null });
    await cms.pages.publish(page._id);
    expect(await indexed(page._id)).toEqual(rowsFor("Overlap new"));
  });

  it("does not bring back a document deleted while it was being indexed", async () => {
    const page = await cms.pages.create({ title: "Overlap deleted" });
    await cms.pages.publish(page._id);
    await cms.pages.delete(page._id);
    expect(await indexed(page._id)).toEqual([]);
  });
});

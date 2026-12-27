import { beforeEach, expect, it, vi } from "vitest";

const config = vi.hoisted(() => ({
  collections: [{ slug: "pages" }, { slug: "home", singleton: true }],
  locales: undefined as { default: string; supported: string[] } | undefined,
}));
vi.mock("virtual:kide/config", () => ({ default: config }));
vi.mock("virtual:kide/api", () => {
  const findById = async (id: string) => ({ _id: id });
  return { cms: { pages: { findById }, home: { findById } } };
});
vi.mock("../../../admin/lib/access", () => ({ canRead: () => true, getVisualStatus: () => null }));

import { GET } from "../edit-bar";

const editUrl = async (query: string) => {
  const context = { url: new URL(`http://x/api/cms/edit-bar?${query}`), locals: { user: { id: "u" } } };
  const response = await GET(context as unknown as Parameters<typeof GET>[0]);
  return ((await response.json()) as { editUrl: string }).editUrl;
};

beforeEach(() => {
  config.locales = { default: "fi", supported: ["fi", "en"] };
});

it("opens the document in the page's language, the default one included", async () => {
  expect(await editUrl("doc=pages:a&locale=fi")).toBe("/admin/pages/a?locale=fi");
  expect(await editUrl("doc=pages:a&locale=en")).toBe("/admin/pages/a?locale=en");
  expect(await editUrl("doc=home:h&locale=en")).toBe("/admin/home?locale=en");
});

it("leaves out a missing or unknown language", async () => {
  expect(await editUrl("doc=pages:a")).toBe("/admin/pages/a");
  expect(await editUrl("doc=pages:a&locale=sv")).toBe("/admin/pages/a");
});

it("leaves out the language on a site without locales", async () => {
  config.locales = undefined;
  expect(await editUrl("doc=pages:a&locale=en")).toBe("/admin/pages/a");
});

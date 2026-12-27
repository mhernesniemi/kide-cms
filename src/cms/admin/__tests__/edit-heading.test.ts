// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EditView, type EditViewData } from "../views/EditView";

vi.mock("../components/FieldControl", () => ({ default: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const headingAfterTyping = async (data: { mode: "new" | "edit"; singleton?: boolean }) => {
  document.body.innerHTML = '<input name="name"><div id="root"></div>';
  const props = {
    href: "/admin/industries/new",
    mode: data.mode,
    variant: "editorial",
    collection: {
      slug: "industries",
      labels: { singular: "Industry", plural: "Industries" },
      fields: { name: { type: "text" } },
      singleton: data.singleton,
    },
    doc: data.mode === "edit" ? { _id: "a", name: "Retail" } : null,
    dates: {},
    versions: [],
    localeStates: [],
    mainFieldSets: [],
    effectiveSidebarFieldSets: [],
    fieldView: {},
    relationMetaByField: {},
    relationLabelsByField: {},
    reverseRefs: [],
    linkableCollections: [],
  } as unknown as EditViewData;
  const root = createRoot(document.querySelector("#root")!);
  await act(async () => root.render(createElement(EditView, props)));
  const input = document.querySelector<HTMLInputElement>('[name="name"]')!;
  input.value = "Moi";
  await act(async () => input.dispatchEvent(new Event("input", { bubbles: true })));
  const text = document.querySelector("h1")?.textContent;
  await act(async () => root.unmount());
  return text;
};

it("follows the collection's label field while typing", async () => {
  expect(await headingAfterTyping({ mode: "new" })).toBe("Moi");
  expect(await headingAfterTyping({ mode: "edit" })).toBe("Moi");
});

it("keeps a singleton's own name", async () => {
  expect(await headingAfterTyping({ mode: "edit", singleton: true })).toBe("Industry");
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import DocumentsDataTable, { type DataTableRow } from "../components/DocumentsDataTable";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const data = ["a", "b", "c"].map((id) => ({
  id,
  editHref: `/admin/posts/${id}`,
  searchText: id,
  locales: [],
  values: { title: id },
}));

const mount = async (props: Record<string, unknown>) => {
  document.body.innerHTML = '<div id="root"></div>';
  const root = createRoot(document.querySelector("#root")!);
  const all = {
    collectionSlug: "posts",
    title: "posts",
    data,
    columns: [{ key: "title", label: "Title", sortable: true }],
    ...props,
  } as unknown as Parameters<typeof DocumentsDataTable>[0];
  await act(async () => root.render(createElement(DocumentsDataTable, all)));
  return root;
};
const rows = () => [...document.querySelectorAll<HTMLElement>("tbody tr")];
const select = (row: HTMLElement) => act(async () => row.querySelector<HTMLElement>('[role="checkbox"]')!.click());
const drag = (row: HTMLElement) => act(async () => void row.dispatchEvent(new Event("dragstart", { bubbles: true })));

it("drags the row alone, or the whole selection when the row is part of it", async () => {
  const onRowsDragStart = vi.fn();
  const root = await mount({ onRowsDragStart });
  const ids = () => (onRowsDragStart.mock.lastCall![0] as DataTableRow[]).map((row) => row.id);
  await drag(rows()[2]);
  expect(ids()).toEqual(["c"]);
  await select(rows()[0]);
  await select(rows()[1]);
  await drag(rows()[1]);
  expect(ids()).toEqual(["a", "b"]);
  await drag(rows()[2]);
  expect(ids()).toEqual(["c"]);
  await act(async () => root.unmount());
});

it("leaves rows undraggable without a drag handler", async () => {
  const root = await mount({});
  expect(rows()[0].hasAttribute("draggable")).toBe(false);
  await act(async () => root.unmount());
});

it("hands the selected rows to a bulk action", async () => {
  const onSelect = vi.fn();
  const root = await mount({ bulkActions: [{ label: "Assign", onSelect }] });
  await select(rows()[0]);
  await select(rows()[2]);
  const trigger = [...document.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("2 selected"),
  )!;
  await act(async () => void trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (el) => el.textContent === "Assign",
  )!;
  await act(async () => item.click());
  expect(onSelect.mock.lastCall![0].map((row: DataTableRow) => row.id)).toEqual(["a", "c"]);
  await act(async () => root.unmount());
});

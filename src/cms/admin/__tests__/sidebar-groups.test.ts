// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { AdminShell, SIDEBAR_SCRIPT, type ShellData } from "../layouts/AdminShell";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const shell = (activeHref: string): ShellData => {
  const group = (name: string, hrefs: string[]) => {
    const items = hrefs.map((href) => ({ href, label: href, icon: { key: "layers" }, active: href === activeHref }));
    return { group: name, items, active: items.some((item) => item.active) };
  };
  return {
    user: { name: "Test", email: "test@example.com" },
    toastStatus: null,
    toastMessage: "",
    embed: false,
    navGroups: [group("Content", ["/admin/articles"]), group("Extra", ["/admin/reports"])],
  } as ShellData;
};

const extra = () => document.querySelector<HTMLDetailsElement>('nav details[data-nav-group="Extra"]')!;
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

it("starts groups open and keeps one the user closed closed after visiting and leaving its page", async () => {
  localStorage.clear();
  new Function(SIDEBAR_SCRIPT)();
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  await act(() => root.render(createElement(AdminShell, { shell: shell("/admin/articles") })));
  expect(extra().open).toBe(true);

  extra().open = false;
  await flush();
  await act(() => root.render(createElement(AdminShell, { shell: shell("/admin/reports") })));
  expect(extra().open).toBe(true);
  await act(() => root.render(createElement(AdminShell, { shell: shell("/admin/articles") })));
  await flush();

  expect(extra().open).toBe(false);
  root.unmount();
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { AdminShell, SIDEBAR_SCRIPT, type ShellData } from "../layouts/AdminShell";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const shell = (activeHref: string): ShellData => {
  const group = (name: string, hrefs: string[], collapsedByDefault: boolean) => {
    const items = hrefs.map((href) => ({ href, label: href, icon: { key: "layers" }, active: href === activeHref }));
    const active = items.some((item) => item.active);
    return { group: name, items, active, collapsed: !active && collapsedByDefault };
  };
  return {
    user: { name: "Test", email: "test@example.com" },
    toastStatus: null,
    toastMessage: "",
    embed: false,
    navGroups: [group("Content", ["/admin/articles"], false), group("Extra", ["/admin/reports"], true)],
  } as ShellData;
};

const extra = () => document.querySelector<HTMLDetailsElement>('nav details[data-nav-group="Extra"]')!;
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

it("keeps a sidebar group the user opened open after visiting and leaving one of its pages", async () => {
  localStorage.clear();
  new Function(SIDEBAR_SCRIPT)();
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  await act(() => root.render(createElement(AdminShell, { shell: shell("/admin/articles") })));
  expect(extra().open).toBe(false);

  extra().open = true;
  await flush();
  await act(() => root.render(createElement(AdminShell, { shell: shell("/admin/reports") })));
  await act(() => root.render(createElement(AdminShell, { shell: shell("/admin/articles") })));
  await flush();

  expect(extra().open).toBe(true);
  root.unmount();
});

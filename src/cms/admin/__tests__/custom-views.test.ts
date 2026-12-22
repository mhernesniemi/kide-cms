import { describe, expect, it, vi } from "vitest";
import { createCustomViews, type CustomViewModules } from "../lib/custom-views";
import { redirect, type CmsContext } from "../../routes/context";

const admin = { id: "u1", email: "a@example.com", name: "Ada", role: "admin" };
const editor = { ...admin, id: "u2", role: "editor" };

const views: CustomViewModules = {
  operations: {
    component: () => null,
    server: {
      label: "Operations",
      icon: "Activity",
      load: ({ user }) => ({ greeting: `hi ${user.name}` }),
      actions: {
        retry: ({ form }) => ({ message: `retried ${form.get("queue")}` }),
        refuse: () => ({ error: "Nothing to retry" }),
        crash: () => {
          throw new Error("boom");
        },
      },
    },
  },
  "data-model": { component: () => null, server: { roles: ["admin", "editor"], group: "Content" } },
};

const context = (path: string, user: CmsContext["locals"]["user"], body?: URLSearchParams): CmsContext => {
  const url = new URL(`http://localhost/admin/${path}`);
  return {
    url,
    params: { path: url.pathname.slice("/admin/".length) },
    locals: { user },
    clientAddress: "127.0.0.1",
    redirect,
    request: new Request(url, body ? { method: "POST", body } : undefined),
  };
};

const custom = createCustomViews(views, ["posts", "users"]);

describe("custom admin views", () => {
  it("routes one-segment paths to a view and leaves everything else alone", () => {
    expect(custom.at("operations")).toBe("operations");
    expect(custom.at("posts")).toBeNull();
    expect(custom.at("operations/123")).toBeNull();
    expect(custom.at("constructor")).toBeNull();
  });

  it("refuses a view named like a collection", () => {
    const clash = createCustomViews({ posts: { component: () => null, server: {} } }, ["posts"]);
    expect(() => clash.at("posts")).toThrow(/same path as the "posts" collection/);
  });

  it("is admin-only unless the view names its roles", () => {
    expect(custom.allowed("operations", admin)).toBe(true);
    expect(custom.allowed("operations", editor)).toBe(false);
    expect(custom.allowed("data-model", editor)).toBe(true);
    expect(custom.allowed("operations", null)).toBe(false);
  });

  it("lists only the views a user may open, labelled", () => {
    expect(custom.nav(editor)).toEqual([
      { label: "Data model", href: "/admin/data-model", icon: undefined, weight: undefined, group: "Content" },
    ]);
    expect(custom.nav(admin).map((item) => item.label)).toEqual(["Operations", "Data model"]);
  });

  it("loads the view's props for the signed-in user", async () => {
    expect(await custom.load("operations", context("operations", admin))).toEqual({ greeting: "hi Ada" });
    expect(await custom.load("data-model", context("data-model", admin))).toEqual({});
  });

  it("runs an action with the posted form and redirects back with its message", async () => {
    const res = await custom.act(
      "operations",
      context("operations?/retry", admin, new URLSearchParams({ queue: "imports" })),
    );
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/admin/operations?_toast=success&_msg=retried+imports");
  });

  it("reports a refused action as an error toast", async () => {
    const res = await custom.act("operations", context("operations?/refuse", admin, new URLSearchParams()));
    expect(res.headers.get("Location")).toBe("/admin/operations?_toast=error&_msg=Nothing+to+retry");
  });

  it("logs a crashing action and shows a generic error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await custom.act("operations", context("operations?/crash", admin, new URLSearchParams()));
    expect(res.headers.get("Location")).toBe("/admin/operations?_toast=error");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("refuses actions to users without the role, and unknown actions", async () => {
    expect((await custom.act("operations", context("operations?/retry", editor, new URLSearchParams()))).status).toBe(
      403,
    );
    expect((await custom.act("operations", context("operations?/nope", admin, new URLSearchParams()))).status).toBe(
      404,
    );
    expect((await custom.act("operations", context("operations", admin, new URLSearchParams()))).status).toBe(404);
  });
});

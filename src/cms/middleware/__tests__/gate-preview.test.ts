import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn<(request: Request) => Promise<Record<string, unknown> | null>>();

vi.mock("virtual:kide/config", () => ({
  default: { collections: [], admin: { auth: { provider: { kind: "custom", getSession } } } },
}));
vi.mock("virtual:kide/runtime", () => ({}));
vi.mock("virtual:kide/db", () => ({ getDb: vi.fn() }));
vi.mock("../scheduler", () => ({ startSchedulerOnce: vi.fn() }));

const { kideMiddleware } = await import("../gate");

const run = () => {
  const url = new URL("https://example.com/about?preview=pages:1");
  const next = vi.fn(async () => new Response("draft"));
  const context = {
    url,
    request: new Request(url),
    locals: {},
    redirect: (location: string) => new Response(null, { status: 302, headers: { Location: location } }),
  };
  return { next, response: kideMiddleware(context as never, next) };
};

beforeEach(() => getSession.mockReset());

describe("?preview with a custom auth provider", () => {
  it("renders the preview for a user the provider signs in", async () => {
    getSession.mockResolvedValue({ id: "1", email: "editor@example.com" });
    const { next, response } = run();
    expect((await response).status).toBe(200);
    expect(next).toHaveBeenCalledOnce();
  });

  it("strips ?preview without a session", async () => {
    getSession.mockResolvedValue(null);
    const { next, response } = run();
    expect((await response).headers.get("Location")).toBe("/about");
    expect(next).not.toHaveBeenCalled();
  });
});

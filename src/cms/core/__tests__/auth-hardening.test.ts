import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { generatedSchema, openTestDatabase, type TestDatabase } from "./test-database";
import { consumeInvite, createInvite, hashToken } from "../auth";
import { clearRateLimit, hitRateLimit, peekRateLimit, recordRateLimit } from "../rate-limit";
import { configureCmsRuntime, resetCmsRuntime } from "../runtime";
import { initSchema, resetSchema } from "../schema";

let sqlite: TestDatabase;

beforeAll(async () => {
  sqlite = await openTestDatabase();
  const db = sqlite.db;
  initSchema(generatedSchema as never);
  configureCmsRuntime({
    getDb: async () => db,
    storage: { putFile: async () => {}, getFile: async () => null, deleteFile: async () => {} },
  });
});

afterEach(() => vi.useRealTimers());
afterAll(async () => {
  resetCmsRuntime();
  resetSchema();
  await sqlite.close();
});

describe("hitRateLimit (increment-and-check)", () => {
  it("allows up to max within a window, then blocks", async () => {
    const opts = { max: 3, windowMs: 60_000 };
    for (let i = 0; i < 3; i++) expect((await hitRateLimit("t1", "k", opts)).ok).toBe(true);
    const blocked = await hitRateLimit("t1", "k", opts);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  it("resets after the window elapses", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const opts = { max: 1, windowMs: 1000 };
    expect((await hitRateLimit("t2", "k", opts)).ok).toBe(true);
    expect((await hitRateLimit("t2", "k", opts)).ok).toBe(false);
    vi.setSystemTime(1500); // past the window
    expect((await hitRateLimit("t2", "k", opts)).ok).toBe(true);
  });

  it("keeps separate buckets and keys independent", async () => {
    const opts = { max: 1, windowMs: 60_000 };
    expect((await hitRateLimit("t3", "a", opts)).ok).toBe(true);
    expect((await hitRateLimit("t3", "b", opts)).ok).toBe(true); // different key
    expect((await hitRateLimit("t4", "a", opts)).ok).toBe(true); // different bucket
  });
});

describe("peek / record / clear (login failure budget)", () => {
  const opts = { max: 2, windowMs: 60_000 };

  it("peek never increments — repeated peeks stay ok", async () => {
    for (let i = 0; i < 5; i++) expect((await peekRateLimit("p1", "k", opts)).ok).toBe(true);
  });

  it("blocks only after enough recorded failures, and clear resets the budget", async () => {
    expect((await peekRateLimit("p2", "k", opts)).ok).toBe(true);
    await recordRateLimit("p2", "k", opts);
    await recordRateLimit("p2", "k", opts); // 2 failures == max
    expect((await peekRateLimit("p2", "k", opts)).ok).toBe(false); // now blocked
    await clearRateLimit("p2", "k"); // e.g. a successful login clears the account budget
    expect((await peekRateLimit("p2", "k", opts)).ok).toBe(true);
  });
});

describe("atomic single-use token consumption", () => {
  it("lets exactly one of two concurrent consumers win", async () => {
    const { token } = await createInvite("user-x");
    const [a, b] = await Promise.all([consumeInvite(token), consumeInvite(token)]);
    const winners = [a, b].filter(Boolean);
    expect(winners).toHaveLength(1);
    expect(winners[0]!.userId).toBe("user-x");
  });

  it("returns null for an already-consumed token", async () => {
    const { token } = await createInvite("user-y");
    expect((await consumeInvite(token))?.userId).toBe("user-y");
    expect(await consumeInvite(token)).toBeNull();
  });

  it("stores invite tokens hashed, not raw", async () => {
    const { token } = await createInvite("user-z");
    const schema = generatedSchema as never as { cmsInvites: any };
    const db = sqlite.db;
    const { eq } = await import("drizzle-orm");
    const raw = await db.select().from(schema.cmsInvites).where(eq(schema.cmsInvites.token, token));
    expect(raw).toHaveLength(0);
    const hashed = await db
      .select()
      .from(schema.cmsInvites)
      .where(eq(schema.cmsInvites.token, await hashToken(token)));
    expect(hashed).toHaveLength(1);
  });
});

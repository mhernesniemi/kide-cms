import type { CmsRoute } from "../../context";
import { eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb } from "virtual:kide/db";
import { auditRequestMeta, hitRateLimit, hashPassword, logAudit } from "virtual:kide/runtime";
import { getAdminAuth, MIN_PASSWORD_LENGTH, setCredentialPassword } from "../../../core";
import { isPostgres } from "../../../core/dialect";
import { authResponse, redirectWithCookies } from "./_better-auth";

export const prerender = false;

export const POST: CmsRoute = async ({ request, clientAddress }) => {
  const ipLimit = await hitRateLimit("setup:ip", clientAddress, {
    max: 10,
    windowMs: 15 * 60 * 1000,
    failClosed: true,
  });
  if (!ipLimit.ok) {
    return new Response(null, { status: 303, headers: { Location: "/admin/setup?error=missing" } });
  }

  const formData = await request.formData();
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!name || !email || !password) {
    return new Response(null, {
      status: 303,
      headers: { Location: "/admin/setup?error=missing" },
    });
  }

  if (password !== confirmPassword) {
    return new Response(null, {
      status: 303,
      headers: { Location: "/admin/setup?error=password" },
    });
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return new Response(null, {
      status: 303,
      headers: { Location: "/admin/setup?error=short" },
    });
  }

  const db = await getDb();
  const schema = await import("virtual:kide/schema");
  const tables = schema.cmsTables as Record<string, { main: any }>;

  if (!tables.users) {
    return Response.json({ error: "Users collection not configured." }, { status: 500 });
  }

  // Prevent setup if an admin already exists (fast path / friendly redirect).
  // Deliberately admin-scoped: seeded demo editors, or an invite that created an
  // editor first, must not strand a project with no way to make its first admin.
  const existing = await db.select().from(tables.users.main).where(eq(tables.users.main.role, "admin")).limit(1);
  if (existing.length > 0) {
    return new Response(null, {
      status: 303,
      headers: { Location: "/admin/login" },
    });
  }

  const id = nanoid();
  const now = new Date().toISOString();
  const hashedPassword = await hashPassword(password);

  // Atomic winner election that leaves no orphan state: a single conditional insert creates
  // the first admin only if none exists yet. Self-recovering — if anything fails there's no
  // marker to strand setup, and a retry just runs the same guarded insert.
  const insertFirstAdmin = sql`
    INSERT INTO cms_users (_id, name, email, role, _auth_email_verified, _created_at, _updated_at)
    SELECT ${id}, ${name}, ${email}, 'admin', ${isPostgres() ? sql`true` : sql`1`}, ${now}, ${now}
    WHERE NOT EXISTS (SELECT 1 FROM cms_users WHERE role = 'admin')
  `;
  if (isPostgres()) {
    // SQLite serializes writers; Postgres needs the lock for the NOT EXISTS to see a concurrent winner.
    await db.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('kide:first-admin'))`);
      await tx.execute(insertFirstAdmin);
    });
  } else {
    await db.run(insertFirstAdmin);
  }

  // Confirm we won the race (our row exists). If not, another concurrent setup created the
  // first admin — send this request to login.
  const mine = await db.select().from(tables.users.main).where(eq(tables.users.main._id, id)).limit(1);
  if (mine.length === 0) {
    return new Response(null, { status: 303, headers: { Location: "/admin/login" } });
  }

  await setCredentialPassword(id, hashedPassword);

  logAudit({
    action: "auth.setup_completed",
    resourceType: "user",
    resourceCollection: "users",
    resourceId: id,
    actor: { id, email, role: "admin" },
    ...auditRequestMeta(request),
  });

  const auth = await getAdminAuth(request);
  const signIn = await authResponse(() =>
    auth.api.signInEmail({ body: { email, password, rememberMe: true }, headers: request.headers, asResponse: true }),
  );
  return redirectWithCookies(signIn.ok ? "/admin" : "/admin/login", signIn);
};

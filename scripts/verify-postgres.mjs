#!/usr/bin/env node
// Assembles a package-mode project from HEAD with the Postgres overlay (adapters/postgres),
// exactly as create-kide-app applies it, then runs it against a real Postgres server:
// push (twice: the second must be a no-op), migrations on a fresh database, build, boot,
// and real requests through setup, content, publish and search.
//
// Uses KIDE_VERIFY_POSTGRES_URL when set (a database it may wipe), otherwise starts a
// throwaway postgres:17 container with Docker. Run: node scripts/verify-postgres.mjs
import { execFileSync, execSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = process.cwd();
const dir = mkdtempSync(path.join(tmpdir(), "kide-pg-verify-"));
const run = (cmd, cwd = dir, env = {}) => execSync(cmd, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
const capture = (cmd, cwd, env = {}) =>
  execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
const MANAGED = ["admin", "client", "core", "internals", "middleware", "platform", "routes"];

let container = null;

try {
  const baseUrl = process.env.KIDE_VERIFY_POSTGRES_URL || startPostgres();
  const url = await databaseUrl(baseUrl, "kide_verify");
  const migrateUrl = await databaseUrl(baseUrl, "kide_verify_migrate");

  console.log(`\n[pg-verify] packing @kidecms/core`);
  const packOut = execFileSync("pnpm", ["--filter", "@kidecms/core", "pack", "--pack-destination", dir], {
    cwd: root,
    encoding: "utf-8",
  });
  const tarball = packOut.trim().split("\n").pop();

  console.log(`[pg-verify] assembling a package-mode Postgres project in ${dir}`);
  const project = path.join(dir, "app");
  cpSync(root, project, {
    recursive: true,
    filter: (src) =>
      !/(^|\/)(node_modules|\.git|dist|\.astro|\.wrangler|\.cms-cache|data)(\/|$)/.test(src) &&
      !src.endsWith("/src/cms/.generated"),
  });
  for (const managed of MANAGED) rmSync(path.join(project, "src/cms", managed), { recursive: true, force: true });
  rmSync(path.join(project, "src/cms/package.json"), { force: true });
  rmSync(path.join(project, "pnpm-workspace.yaml"), { force: true });
  rmSync(path.join(project, "packages"), { recursive: true, force: true });
  rmSync(path.join(project, "scripts/generate-test-fixtures.ts"), { force: true });
  // create-kide-app drops these in package mode: the runtime they test lives in node_modules.
  rmSync(path.join(project, "vitest.workers.config.ts"), { force: true });
  rmSync(path.join(project, "tsconfig.cloudflare.json"), { force: true });
  applyPostgresOverlay(project, tarball);
  rmSync(path.join(project, "adapters"), { recursive: true, force: true });

  // Search is opt-in per collection; the probe below needs it.
  const pagesPath = path.join(project, "src/cms/collections/pages.ts");
  writeFileSync(
    pagesPath,
    readFileSync(pagesPath, "utf8").replace("drafts: true,", "drafts: true,\n  searchable: true,"),
  );
  mkdirSync(path.join(project, "src/pages/api"), { recursive: true });
  writeFileSync(
    path.join(project, "src/pages/api/search-check.ts"),
    [
      'import type { APIRoute } from "astro";',
      'import { search } from "../../cms/runtime";',
      "",
      "export const prerender = false;",
      "",
      "export const GET: APIRoute = async ({ url }) =>",
      '  Response.json(await search(url.searchParams.get("q") ?? ""));',
      "",
    ].join("\n"),
  );

  const env = { CMS_DATABASE_URL: url };
  console.log("[pg-verify] installing + building");
  run("pnpm install --prefer-offline --no-frozen-lockfile", project);
  run("pnpm cms:generate", project, env);
  assert(
    readFileSync(path.join(project, "src/cms/.generated/schema.ts"), "utf8").includes("drizzle-orm/pg-core"),
    "the generator did not emit a Postgres schema",
  );
  // An app sharing the database, with index names an app's own auth and pages tables would use.
  await withSql(url, (sql) =>
    sql.unsafe(
      [
        "CREATE TYPE app_status AS ENUM ('open', 'paid')",
        "CREATE TABLE app_orders (id serial PRIMARY KEY, status app_status)",
        "CREATE TABLE auth_verifications (id text PRIMARY KEY, identifier text)",
        "CREATE INDEX auth_verifications_identifier_idx ON auth_verifications (identifier)",
        "CREATE TABLE pages (id serial PRIMARY KEY, updated_at text)",
        "CREATE INDEX pages_updated_idx ON pages (updated_at)",
      ].join("; "),
    ),
  );
  run("pnpm cms:push", project, env);
  const again = capture("pnpm exec kide push", project, env);
  assert(again.includes("Schema already in sync"), `a second push was not a no-op:\n${again}`);
  await withSql(url, (sql) =>
    sql.unsafe("SELECT 1 FROM app_orders; SELECT 1 FROM auth_verifications; SELECT 1 FROM pages"),
  );
  console.log("[pg-verify] ✓ push applies, is idempotent and leaves the app's own tables alone");

  run("pnpm db:generate", project, env);
  // A host app's own Drizzle history, newer than any Kide migration, must not hide Kide's.
  await withSql(migrateUrl, (sql) =>
    sql.unsafe(`CREATE SCHEMA drizzle;
      CREATE TABLE drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint);
      INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('host-app', 4102444800000);`),
  );
  run("pnpm exec kide migrate", project, { CMS_DATABASE_URL: migrateUrl });
  await withSql(migrateUrl, (sql) => sql.unsafe("SELECT 1 FROM cms_users"));
  run("pnpm exec kide migrate", project, { CMS_DATABASE_URL: migrateUrl });
  run("pnpm exec kide migrate --check", project, { CMS_DATABASE_URL: migrateUrl });
  const pushedOverMigrations = capture("pnpm exec kide push", project, { CMS_DATABASE_URL: migrateUrl });
  assert(
    pushedOverMigrations.includes("Schema already in sync"),
    `migrations and push disagree:\n${pushedOverMigrations}`,
  );
  // A database migrated by Kide 0.47.0 keeps its history in Drizzle's default table.
  await withSql(migrateUrl, (sql) =>
    sql.unsafe(`INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
        SELECT hash, created_at FROM drizzle.__kide_migrations;
      DROP TABLE drizzle.__kide_migrations;`),
  );
  run("pnpm exec kide migrate", project, { CMS_DATABASE_URL: migrateUrl });
  console.log("[pg-verify] ✓ migrations apply, re-run cleanly, match the schema and keep to their own table");

  run("pnpm exec astro check", project);
  run("pnpm exec astro build", project);
  console.log("[pg-verify] ✓ build clean");

  await bootAndProbe(project, url);
  console.log("\n[pg-verify] ✓ Postgres project builds, migrates and serves requests");
} finally {
  if (container) execSync(`docker rm -f ${container}`, { stdio: "ignore" });
  rmSync(dir, { recursive: true, force: true });
}

// What create-kide-app does when PostgreSQL is chosen (see adapters/postgres/README.md).
function applyPostgresOverlay(project, tarball) {
  const overlay = path.join(project, "adapters/postgres");
  cpSync(path.join(overlay, "drizzle.config.ts"), path.join(project, "drizzle.config.ts"));
  cpSync(path.join(overlay, "compose.yaml"), path.join(project, "compose.yaml"));
  writeFileSync(
    path.join(project, "src/cms/adapters/db.ts"),
    'export * from "@kidecms/core/platform/node/postgres";\n',
  );

  const configPath = path.join(project, "src/cms/cms.config.ts");
  const config = readFileSync(configPath, "utf8");
  assert(config.includes("defineConfig({\n"), "cms.config.ts has no defineConfig({ to extend");
  writeFileSync(
    configPath,
    config.replace("defineConfig({\n", 'defineConfig({\n  database: { dialect: "postgres" },\n'),
  );

  const pkgPath = path.join(project, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const patch = JSON.parse(readFileSync(path.join(overlay, "package.patch.json"), "utf8"));
  Object.assign(pkg.dependencies, patch.dependencies.add);
  for (const name of patch.dependencies.remove) delete pkg.dependencies[name];
  for (const name of patch.devDependencies.remove) delete pkg.devDependencies[name];
  pkg.dependencies["@kidecms/core"] = `file:${tarball}`;
  for (const name of ["test:fixtures", "test:workers", "check:cloudflare"]) delete pkg.scripts[name];
  for (const name of [
    "@cloudflare/vitest-pool-workers",
    "@cloudflare/workers-types",
    "jsdom",
    "@electric-sql/pglite",
  ]) {
    delete pkg.devDependencies[name];
  }
  pkg.scripts.check = "astro check && eslint .";
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
}

function startPostgres() {
  container = `kide-verify-pg-${process.pid}`;
  console.log(`[pg-verify] starting ${container}`);
  execSync(
    `docker run -d --rm --name ${container} -e POSTGRES_USER=kide -e POSTGRES_PASSWORD=kide -e POSTGRES_DB=kide -p 127.0.0.1::5432 postgres:17-alpine`,
    { stdio: "ignore" },
  );
  const port = capture(`docker port ${container} 5432/tcp`, root).trim().split(":").pop();
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      execSync(`docker exec ${container} pg_isready -U kide -d kide -h 127.0.0.1`, { stdio: "ignore" });
      return `postgres://kide:kide@127.0.0.1:${port}/kide`;
    } catch {
      execSync("sleep 1");
    }
  }
  throw new Error("[pg-verify] Postgres did not become ready");
}

async function withSql(url, run) {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

// A fresh database per run, next to the one the URL names.
async function databaseUrl(baseUrl, name) {
  await withSql(baseUrl, async (sql) => {
    await sql.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await sql.unsafe(`CREATE DATABASE ${name}`);
  });
  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

function assert(cond, message) {
  if (!cond) throw new Error(`[pg-verify] ${message}`);
}

async function bootAndProbe(project, url) {
  const port = 18789;
  const child = spawn("node", ["dist/server/entry.mjs"], {
    cwd: project,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      CMS_DATABASE_URL: url,
      KIDE_SECRET: "verify-only-secret-0123456789abcdef",
    },
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const check = (cond, message) => {
    if (!cond) throw new Error(`[pg-verify] ${message}\n--- server output ---\n${output}`);
  };

  try {
    const base = `http://127.0.0.1:${port}`;
    const start = Date.now();
    for (;;) {
      try {
        await fetch(`${base}/admin`, { method: "HEAD", redirect: "manual" });
        break;
      } catch {
        check(Date.now() - start < 30_000, "server did not become ready within 30s");
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    const health = await fetch(`${base}/api/cms/health`);
    check(health.status === 200, `GET /api/cms/health → ${health.status}`);

    const notReady = await fetch(`${base}/admin`, { redirect: "manual" });
    check(notReady.status === 302 || notReady.status === 303, `GET /admin (no user) → ${notReady.status}`);

    const same = { Origin: base, "Sec-Fetch-Site": "same-origin" };
    const setup = await fetch(`${base}/api/cms/auth/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...same },
      body: new URLSearchParams({
        name: "Verify Admin",
        email: "verify@example.com",
        password: "verify-postgres-password",
        confirmPassword: "verify-postgres-password",
      }),
      redirect: "manual",
    });
    const cookie = setup.headers.get("set-cookie");
    check(setup.status < 500 && cookie, `POST /api/cms/auth/setup → ${setup.status}`);
    const authed = { cookie, ...same };

    const admin = await fetch(`${base}/admin`, { headers: { cookie }, redirect: "manual" });
    check(admin.status < 400, `GET /admin (authed) → ${admin.status} ${admin.headers.get("location")}`);

    const body = {
      type: "root",
      children: [{ type: "paragraph", children: [{ type: "text", value: "Postgres keeps the lighthouse running." }] }],
    };
    const created = await fetch(`${base}/api/cms/pages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authed },
      body: JSON.stringify({ title: "Lighthouse keeper", body }),
    });
    const page = await created.json().catch(() => ({}));
    check(created.status === 201 && page._id, `POST /api/cms/pages → ${created.status} ${JSON.stringify(page)}`);

    const published = await fetch(`${base}/api/cms/pages/${page._id}/publish`, { method: "POST", headers: authed });
    check(published.status === 200, `publish → ${published.status}`);

    const list = await fetch(`${base}/admin/pages`, { headers: { cookie } });
    const listHtml = await list.text();
    check(list.status === 200 && listHtml.includes("Lighthouse keeper"), `GET /admin/pages → ${list.status}`);

    let hits = [];
    for (let attempt = 0; attempt < 20 && hits.length === 0; attempt++) {
      hits = await (await fetch(`${base}/api/search-check?q=lighthose`)).json();
      if (hits.length === 0) await new Promise((r) => setTimeout(r, 250));
    }
    check(hits.length === 1 && hits[0].docId === page._id, `search for a typo found ${JSON.stringify(hits)}`);
    check(!output.includes("pg_trgm is not available"), "pg_trgm was not installed on a stock Postgres");

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const form = new FormData();
    form.set("file", new Blob([png], { type: "image/png" }), "probe.png");
    const upload = await fetch(`${base}/api/cms/assets/upload`, { method: "POST", headers: authed, body: form });
    check(upload.status < 400, `POST /api/cms/assets/upload → ${upload.status}`);
    console.log("[pg-verify] ✓ setup, admin, create, publish, search and upload work");
  } finally {
    child.kill("SIGTERM");
  }
}

#!/usr/bin/env node
// Adds Kide to a fresh SvelteKit app with the real `create-kide-app --add`, from this repo's
// committed ref and a freshly packed @kidecms/core: once on SQLite, once sharing the app's own
// Postgres. Each app must type-check, keep its own hook and pages working, and serve Kide's
// admin and API through setup, content, publish and upload. Run: node scripts/verify-add.mjs
// Narrow with --database=sqlite|postgres.
// KIDE_SCAFFOLDER=/path/to/create-kide-app/index.js tests an unpublished scaffolder.
// KIDE_VERIFY_POSTGRES_URL names a Postgres it may wipe; otherwise Docker starts one.
import { execFileSync, execSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

// Pinned so a new sv release can't change the app under test between two Kide releases.
const SV = "sv@1.12.1";

const root = process.cwd();
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((arg) => arg.startsWith("--") && arg.includes("="))
    .map((arg) => arg.slice(2).split("=")),
);
const databases = ["sqlite", "postgres"].filter((database) => !args.database || args.database === database);
if (databases.length === 0) throw new Error("--database must be sqlite or postgres");

const git = (...gitArgs) => execFileSync("git", gitArgs, { cwd: root, encoding: "utf-8" }).trim();
const ref =
  process.env.KIDE_SCAFFOLD_REF ||
  (process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : null) ||
  git("rev-parse", "--abbrev-ref", "HEAD");
if (ref === "HEAD") throw new Error("Detached HEAD: set KIDE_SCAFFOLD_REF to a branch or tag.");
if (git("status", "--porcelain")) {
  console.warn("[add-verify] uncommitted changes are not tested: the scaffolder clones committed history");
}

const scaffolder = process.env.KIDE_SCAFFOLDER
  ? ["node", [path.resolve(process.env.KIDE_SCAFFOLDER)]]
  : ["pnpm", ["dlx", "create-kide-app@latest"]];

const dir = mkdtempSync(path.join(tmpdir(), "kide-add-verify-"));
const run = (cmd, cwd, env = {}) => execSync(cmd, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

// The app's own hook claims all of /api, as the Himma POC's does for its Hono API; Kide's
// hook must run first or every admin save lands there.
const APP_HOOK = `import type { Handle } from "@sveltejs/kit/hooks";

export const handle: Handle = async ({ event, resolve }) => {
  if (event.url.pathname.startsWith("/api/")) return new Response("app api");
  return resolve(event);
};
`;

// Tables and indexes named the way an app's own auth and pages would be: before 0.46 Kide's
// unprefixed index names collided with them.
const APP_SCHEMA = [
  "CREATE TABLE auth_verifications (id text PRIMARY KEY, identifier text)",
  "CREATE INDEX auth_verifications_identifier_idx ON auth_verifications (identifier)",
  "CREATE TABLE pages (id serial PRIMARY KEY, updated_at text)",
  "CREATE INDEX pages_updated_idx ON pages (updated_at)",
].join("; ");

let container = null;
const failures = [];

try {
  console.log(`\n[add-verify] packing @kidecms/core into ${dir}`);
  const tarball = execFileSync("pnpm", ["--filter", "@kidecms/core", "pack", "--pack-destination", dir], {
    cwd: root,
    encoding: "utf-8",
  })
    .trim()
    .split("\n")
    .pop();

  for (const database of databases) {
    const app = path.join(dir, `app-${database}`);
    let child = null;
    let logs = "";
    try {
      console.log(`\n[add-verify] ${database}: creating a SvelteKit app with ${SV}`);
      run(`pnpm dlx ${SV} create ${path.basename(app)} --template minimal --types ts --no-add-ons --install pnpm`, dir);
      writeFileSync(path.join(app, "src/hooks.server.ts"), APP_HOOK);

      let databaseUrl = null;
      if (database === "postgres") {
        databaseUrl = await freshDatabase(process.env.KIDE_VERIFY_POSTGRES_URL || startPostgres(), "kide_add_verify");
        await withSql(databaseUrl, (sql) => sql.unsafe(APP_SCHEMA));
        writeFileSync(path.join(app, ".env"), `DATABASE_URL=${databaseUrl}\n`);
      }
      run("git init -q && git add -A && git -c user.name=verify -c user.email=verify@example.com commit -qm app", app);

      console.log(`[add-verify] ${database}: create-kide-app --add from ${ref}`);
      execFileSync(
        scaffolder[0],
        [
          ...scaffolder[1],
          "--add",
          `--database=${database}`,
          ...(database === "postgres" ? ["--shared-database"] : []),
        ],
        {
          cwd: app,
          stdio: "inherit",
          env: {
            ...process.env,
            KIDE_TEMPLATE_REPO: `file://${root}`,
            KIDE_TEMPLATE_REF: ref,
            KIDE_CORE_SPEC: `file:${tarball}`,
          },
        },
      );
      // --add reports a failed push and carries on; pushing again must find nothing left to do.
      const again = execSync("pnpm exec kide push", { cwd: app, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] });
      assert(again.includes("Schema already in sync"), `Kide's tables were not created by --add:\n${again}`);
      assert(
        readFileSync(path.join(app, "src/hooks.server.ts"), "utf-8").includes("sequence(kideHandle, appHandle)"),
        "the app's hook was not composed after Kide's",
      );

      console.log(`[add-verify] ${database}: type-checking`);
      run("pnpm check", app);

      const port = await freePort();
      const base = `http://localhost:${port}`;
      console.log(`[add-verify] ${database}: vite dev on :${port}`);
      child = spawn("pnpm", ["exec", "vite", "dev", "--port", String(port), "--strictPort"], {
        cwd: app,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (chunk) => (logs += chunk));
      child.stderr.on("data", (chunk) => (logs += chunk));
      await waitFor(`${base}/api/cms/health`);

      const home = await fetch(`${base}/`);
      assert(home.status === 200, `GET / → ${home.status}`);
      const appApi = await fetch(`${base}/api/hello`);
      assert(appApi.status === 200 && (await appApi.text()) === "app api", `the app's /api hook → ${appApi.status}`);
      const admin = await fetch(`${base}/admin`, { redirect: "manual" });
      assert(admin.headers.get("location")?.includes("/admin/setup"), `GET /admin → ${admin.status}, not setup`);

      await editorFlow(base);

      if (databaseUrl) {
        await withSql(databaseUrl, (sql) =>
          sql.unsafe("SELECT 1 FROM auth_verifications; SELECT 1 FROM pages; SELECT 1 FROM cms_pages"),
        );
      }

      const errors = logs.split("\n").filter((line) => /\[ERROR\]|Internal server error|Error: /.test(line));
      assert(errors.length === 0, `dev server logged errors:\n${errors.join("\n").slice(0, 4000)}`);
      console.log(`[add-verify] ✓ ${database}`);
    } catch (error) {
      console.error(`[add-verify] ✗ ${database}: ${error.message}`);
      if (logs) console.error(`--- dev server logs ---\n${logs.slice(-6000)}`);
      failures.push(database);
    } finally {
      if (child) process.kill(-child.pid, "SIGTERM");
    }
  }
} finally {
  if (container) execSync(`docker rm -f ${container}`, { stdio: "ignore" });
  rmSync(dir, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n[add-verify] ✗ failed: ${failures.join(", ")}`);
  process.exit(1);
}
console.log(`\n[add-verify] ✓ Kide adds to a SvelteKit app on ${databases.join(" and ")}`);

async function editorFlow(base) {
  const same = { Origin: base, "Sec-Fetch-Site": "same-origin" };
  const setup = await fetch(`${base}/api/cms/auth/setup`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...same },
    body: new URLSearchParams({
      name: "Verify Admin",
      email: "verify@example.com",
      password: "verify-add-password",
      confirmPassword: "verify-add-password",
    }),
    redirect: "manual",
  });
  const cookie = setup.headers.get("set-cookie")?.split(";")[0];
  assert(setup.status < 500 && cookie, `POST /api/cms/auth/setup → ${setup.status}`);
  const authed = { cookie, ...same };

  const body = { type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: "Added." }] }] };
  const created = await fetch(`${base}/api/cms/pages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authed },
    body: JSON.stringify({ title: "Added to an app", body }),
  });
  const page = await created.json().catch(() => ({}));
  assert(created.status === 201 && page._id, `POST /api/cms/pages → ${created.status} ${JSON.stringify(page)}`);

  const published = await fetch(`${base}/api/cms/pages/${page._id}/publish`, { method: "POST", headers: authed });
  assert(published.status === 200, `publish → ${published.status}`);

  const list = await fetch(`${base}/admin/pages`, { headers: { cookie } });
  assert(list.status === 200 && (await list.text()).includes("Added to an app"), `GET /admin/pages → ${list.status}`);

  const form = new FormData();
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  form.set("file", new Blob([png], { type: "image/png" }), "probe.png");
  const upload = await fetch(`${base}/api/cms/assets/upload`, { method: "POST", headers: authed, body: form });
  assert(upload.status < 400, `POST /api/cms/assets/upload → ${upload.status}`);
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${url} never answered`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startPostgres() {
  container = `kide-add-verify-pg-${process.pid}`;
  console.log(`[add-verify] starting ${container}`);
  execSync(
    `docker run -d --rm --name ${container} -e POSTGRES_USER=kide -e POSTGRES_PASSWORD=kide -e POSTGRES_DB=kide -p 127.0.0.1::5432 postgres:17-alpine`,
    { stdio: "ignore" },
  );
  const port = execSync(`docker port ${container} 5432/tcp`, { encoding: "utf-8" }).trim().split(":").pop();
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      execSync(`docker exec ${container} pg_isready -U kide -d kide -h 127.0.0.1`, { stdio: "ignore" });
      return `postgres://kide:kide@127.0.0.1:${port}/kide`;
    } catch {
      execSync("sleep 1");
    }
  }
  throw new Error("[add-verify] Postgres did not become ready");
}

async function withSql(url, query) {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await query(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function freshDatabase(baseUrl, name) {
  await withSql(baseUrl, async (sql) => {
    await sql.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await sql.unsafe(`CREATE DATABASE ${name}`);
  });
  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

#!/usr/bin/env node
// Assembles a PACKAGE-MODE project from HEAD — the thin template with
// @kidecms/core installed from a freshly packed tarball instead of the
// embedded workspace — then builds, boots the Node server, and drives real
// requests through setup/login/upload. This is the anti-drift gate proving the
// same source serves both distribution modes. Run: pnpm verify:package
import { execFileSync, execSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = process.cwd();
const dir = mkdtempSync(path.join(tmpdir(), "kide-pkg-verify-"));
const run = (cmd, cwd = dir) => execSync(cmd, { cwd, stdio: "inherit" });

// Managed dirs are deleted from the scaffold — the tarball provides them.
const MANAGED = ["admin", "client", "core", "internals", "middleware", "platform", "routes"];

try {
  console.log(`\n[pkg-verify] packing @kidecms/core`);
  const packOut = execFileSync("pnpm", ["--filter", "@kidecms/core", "pack", "--pack-destination", dir], {
    cwd: root,
    encoding: "utf-8",
  });
  const tarball = packOut.trim().split("\n").pop();

  console.log(`[pkg-verify] assembling package-mode project in ${dir}`);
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
  rmSync(path.join(project, "adapters"), { recursive: true, force: true });
  rmSync(path.join(project, "packages"), { recursive: true, force: true });

  const pkgPath = path.join(project, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  pkg.dependencies["@kidecms/core"] = `file:${tarball}`;
  // Mirror create-kide-app's package-mode pruning.
  delete pkg.scripts["test:fixtures"];
  delete pkg.devDependencies["@cloudflare/vitest-pool-workers"];
  delete pkg.devDependencies["@cloudflare/workers-types"];
  delete pkg.devDependencies["jsdom"];
  rmSync(path.join(project, "scripts/generate-test-fixtures.ts"), { force: true });
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
  // A custom admin page exactly as the docs show it, so the documented layout import stays working.
  mkdirSync(path.join(project, "src/pages/admin"), { recursive: true });
  writeFileSync(
    path.join(project, "src/pages/admin/custom-check.astro"),
    [
      "---",
      'import AdminLayout from "@kidecms/core/admin/layouts/AdminLayout.astro";',
      "---",
      "",
      '<AdminLayout title="Custom | Admin">',
      "  <h1>custom-page-ok</h1>",
      "</AdminLayout>",
      "",
    ].join("\n"),
  );
  // A project admin view with a loader and an action, as the docs show it.
  mkdirSync(path.join(project, "src/cms/views"), { recursive: true });
  writeFileSync(
    path.join(project, "src/cms/views/ops-check.tsx"),
    [
      'import { Badge } from "@kidecms/core/ui/badge";',
      'import { Button } from "@kidecms/core/ui/button";',
      "",
      "export default function OpsCheck({ who }: { who: string }) {",
      "  return (",
      '    <form method="post" action="?/ping" data-kide-submit>',
      '      <h1 className="tracking-[0.37em]">ops-view-ok for {who}</h1>',
      '      <input type="hidden" name="echo" value="pong" />',
      "      <Badge>ui-badge-ok</Badge>",
      '      <Button type="submit">Ping</Button>',
      "    </form>",
      "  );",
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(
    path.join(project, "src/cms/views/ops-check.server.ts"),
    [
      'import type { CustomViewServer } from "@kidecms/core";',
      "",
      'export const label = "Ops check";',
      'export const icon = "activity";',
      'export const load: CustomViewServer["load"] = ({ user }) => ({ who: user.email });',
      'export const actions: CustomViewServer["actions"] = {',
      '  ping: ({ form }) => ({ message: `got ${form.get("echo")}` }),',
      "};",
      "",
    ].join("\n"),
  );
  // A view placed in a built-in group instead of Custom.
  writeFileSync(
    path.join(project, "src/cms/views/content-check.tsx"),
    "export default () => <h1>content-check</h1>;\n",
  );
  writeFileSync(path.join(project, "src/cms/views/content-check.server.ts"), 'export const group = "Content";\n');
  // Keep pnpm-lock.yaml: only the @kidecms/core dep re-resolves; everything else
  // stays pinned (mirrors how create-kide-app scaffolds from a cloned tag).

  console.log("[pkg-verify] installing + building");
  // --no-frozen-lockfile: the dep swap above diverges from the lockfile; CI defaults to frozen
  run("pnpm install --prefer-offline --no-frozen-lockfile", project);
  run("pnpm cms:generate", project);
  run("pnpm cms:push", project);
  run("pnpm exec vitest run --passWithNoTests", project); // project-owned tests must pass in package mode
  run("pnpm exec astro build", project);
  console.log("[pkg-verify] ✓ build clean");

  console.log("[pkg-verify] booting the Node server and driving real requests");
  await bootAndProbe(project);
  console.log("[pkg-verify] ✓ package mode builds AND serves requests without crashing");

  const created = execSync("pnpm exec kide admin", {
    cwd: project,
    input: "Piped Admin\npiped@example.com\npiped-password-0123\n",
    encoding: "utf8",
  });
  if (!created.includes('Admin user "Piped Admin" created'))
    throw new Error(`kide admin with piped answers:\n${created}`);
  console.log("[pkg-verify] ✓ kide admin takes piped answers");

  console.log("[pkg-verify] testing eject");
  verifyEject(project);
  console.log("\n[pkg-verify] ✓ package mode + eject verified");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

function verifyEject(project) {
  const read = (p) => readFileSync(path.join(project, p), "utf8");
  const dep = () => JSON.parse(read("package.json")).dependencies["@kidecms/core"];
  const exists = (p) => existsSync(path.join(project, p));
  const check = (cond, msg) => {
    if (!cond) throw new Error(`[pkg-verify] eject: ${msg}`);
  };

  // Removed/unknown flags must never fall through into the irreversible eject.
  for (const flag of ["--undo", "--force", "--nonsense"]) {
    let flagRefused = false;
    try {
      execSync(`pnpm exec kide eject ${flag}`, { cwd: project, stdio: "pipe" });
    } catch {
      flagRefused = true;
    }
    check(flagRefused, `eject did not reject ${flag}`);
    check(!exists("src/cms/core"), `eject ran despite ${flag}`);
  }
  execSync("pnpm exec kide eject --help", { cwd: project, stdio: "pipe" }); // must exit 0 without ejecting
  check(!exists("src/cms/core"), "eject ran on --help");

  // A pre-existing workspace file that doesn't list src/cms must make eject
  // refuse before touching anything.
  const workspacePath = path.join(project, "pnpm-workspace.yaml");
  writeFileSync(workspacePath, "packages:\n  - some/other\n");
  let refused = false;
  try {
    execSync("pnpm exec kide eject", { cwd: project, stdio: "pipe" });
  } catch {
    refused = true;
  }
  check(refused, "eject did not refuse a foreign pnpm-workspace.yaml");
  check(!exists("src/cms/core"), "eject mutated the project despite refusing");
  rmSync(workspacePath, { force: true });

  run("pnpm exec kide eject", project);
  check(exists("src/cms/core/index.ts"), "src/cms/core missing after eject");
  check(exists("src/cms/package.json"), "src/cms/package.json missing after eject");
  check(exists("pnpm-workspace.yaml"), "pnpm-workspace.yaml missing after eject");
  check(dep() === "workspace:*", `dependency is ${dep()}, expected workspace:*`);
  run("pnpm cms:generate", project); // embedded mode must still generate via the workspace bin
}

async function bootAndProbe(project) {
  const port = 18788;
  const child = spawn("node", ["dist/server/entry.mjs"], {
    cwd: project,
    stdio: ["ignore", "pipe", "pipe"],
    // Production builds refuse to sign admin sessions without a secret.
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      KIDE_SECRET: "verify-only-secret-0123456789abcdef",
    },
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));

  try {
    const base = `http://127.0.0.1:${port}`;
    await waitForServer(base, 30_000);

    // No admin yet → middleware must redirect to /admin/setup, not 500.
    const notReady = await fetch(`${base}/admin`, { redirect: "manual" });
    assert(
      notReady.status === 302 || notReady.status === 303,
      `GET /admin (no user) → ${notReady.status}, expected a redirect`,
    );

    const setupBody = new URLSearchParams({
      name: "Verify Admin",
      email: "verify@example.com",
      password: "verify-package-mode-password",
      confirmPassword: "verify-package-mode-password",
    });
    const setupRes = await fetch(`${base}/api/cms/auth/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: base, "Sec-Fetch-Site": "same-origin" },
      body: setupBody,
      redirect: "manual",
    });
    assert(setupRes.status < 500, `POST /api/cms/auth/setup → ${setupRes.status} ${await safeText(setupRes)}`);
    const cookie = setupRes.headers.get("set-cookie");
    assert(cookie, `setup did not return a session cookie (status ${setupRes.status})`);

    const admin = await fetch(`${base}/admin`, { headers: { cookie }, redirect: "manual" });
    assert(admin.status < 500, `GET /admin (authed) → ${admin.status}`);

    const custom = await fetch(`${base}/admin/custom-check`, { headers: { cookie }, redirect: "manual" });
    const customHtml = await safeText(custom);
    assert(
      custom.status === 200 &&
        customHtml.includes("custom-page-ok") &&
        customHtml.includes('component="CommandPalette"'),
      `GET /admin/custom-check (custom page on AdminLayout.astro) → ${custom.status}\n${customHtml.slice(0, 500)}`,
    );

    const view = await fetch(`${base}/admin/ops-check`, { headers: { cookie }, redirect: "manual" });
    const viewHtml = await safeText(view);
    assert(
      view.status === 200 &&
        viewHtml.includes("ops-view-ok for <!-- -->verify@example.com") &&
        viewHtml.includes("Ops check") &&
        viewHtml.includes("ui-badge-ok") &&
        viewHtml.includes('href="/admin/ops-check"'),
      `GET /admin/ops-check (project view with sidebar entry) → ${view.status}\n${viewHtml.slice(0, 500)}`,
    );
    const ping = await fetch(`${base}/admin/ops-check?/ping`, {
      method: "POST",
      headers: {
        cookie,
        Origin: base,
        "Sec-Fetch-Site": "same-origin",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ echo: "pong" }),
      redirect: "manual",
    });
    assert(
      ping.status === 303 && ping.headers.get("location") === "/admin/ops-check?_toast=success&_msg=got+pong",
      `POST /admin/ops-check?/ping → ${ping.status} ${ping.headers.get("location")}`,
    );
    const anonymous = await fetch(`${base}/admin/ops-check?/ping`, {
      method: "POST",
      headers: { Origin: base, "Sec-Fetch-Site": "same-origin" },
      redirect: "manual",
    });
    assert(anonymous.status !== 303 || !anonymous.headers.get("location")?.includes("_toast"), "anonymous action ran");
    const stylesheets = [...viewHtml.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
    const css = (await Promise.all(stylesheets.map((href) => fetch(new URL(href, base)).then((r) => r.text())))).join(
      "",
    );
    assert(css.includes(".37em"), `admin CSS lacks the project view's Tailwind class (${stylesheets.join(", ")})`);
    for (const page of ["/admin/assets", "/admin/account"]) {
      const html = await safeText(await fetch(`${base}${page}`, { headers: { cookie } }));
      assert(html.includes('href="/admin/ops-check"'), `GET ${page} lacks the project view's sidebar entry`);
      assert(
        /<details[^>]*data-nav-group="Custom"[^>]*\sopen/.test(html),
        `GET ${page} renders the Custom group closed`,
      );
      const contentGroup = html.match(/<details[^>]*data-nav-group="Content"[\s\S]*?<\/details>/)?.[0] ?? "";
      assert(
        contentGroup.includes('href="/admin/content-check"'),
        `GET ${page} doesn't list content-check under Content`,
      );
    }

    // Asset round-trip through the node storage adapter.
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const form = new FormData();
    form.set("file", new Blob([png], { type: "image/png" }), "probe.png");
    const uploadRes = await fetch(`${base}/api/cms/assets/upload`, {
      method: "POST",
      headers: { cookie, Origin: base, "Sec-Fetch-Site": "same-origin" },
      body: form,
      redirect: "manual",
    });
    const uploadBody = await safeText(uploadRes);
    assert(uploadRes.status < 400, `POST /api/cms/assets/upload → ${uploadRes.status}\n${uploadBody.slice(0, 500)}`);
  } finally {
    child.kill("SIGTERM");
  }

  async function waitForServer(base, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        await fetch(`${base}/admin`, { method: "HEAD", redirect: "manual" });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    throw new Error(`server did not become ready within ${timeoutMs}ms.\n--- output ---\n${output}`);
  }

  function assert(cond, message) {
    if (!cond) throw new Error(`${message}\n--- server output ---\n${output}`);
  }

  async function safeText(res) {
    try {
      return await res.text();
    } catch {
      return "";
    }
  }
}

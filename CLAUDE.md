# Kide CMS

Code-first, single-schema CMS that runs inside a Vite-powered app: Astro 7 (this repo's template) or SvelteKit (`adapters/sveltekit`). The CMS runtime is the `@kidecms/core` workspace package embedded at `src/cms/` (linked via `pnpm-workspace.yaml` + `"@kidecms/core": "workspace:*"`). The same package can be installed from npm instead ("package mode") — this repo is both the embedded template and the package source. In this repo you edit the runtime directly — own your code.

## Repo Structure

```
src/
  cms/                    # = the @kidecms/core package (own package.json) + project-owned files
    package.json          # @kidecms/core — exports map, `kide` bin, package deps
    # project-owned (stay in the user's project in both modes):
    cms.config.ts         # CMS configuration (collections, admin, locales)
    collections/          # Collection definitions
    adapters/             # db, email, storage adapters
    fields/               # Custom admin field components (user-authored .tsx, optional)
    runtime.ts            # Composition root — wires adapters into the core runtime
    migrations/           # Drizzle migrations (D1 always; Node opt-in via CMS_MIGRATE_ON_BOOT / `kide migrate`, else cms:push)
    .generated/           # Auto-generated schema/types/validators/api (do not edit)
    # managed package dirs (published to npm; in package mode these live in node_modules):
    core/                 # CMS runtime library (define, api, auth, schema, content, ...)
    admin/                # Admin UI (components, layouts, views, lib, render/ = SSR + islands, client/ = browser entry)
    routes/               # Admin pages (.tsx) + API routes, dispatched by Kide's own router (table.ts)
    middleware/           # Host-neutral request middleware (gate.ts) + the Astro wrapper (auth.ts)
    client/               # preview.ts — browser-side live-preview client
    platform/             # node / cloudflare database + storage implementations, s3 storage
    internals/            # Runner scripts, integration.ts, cli.mjs (`kide` bin), virtual.d.ts
  components/             # App-level components (incl. BlockRenderer)
  layouts/, pages/, styles/, env.d.ts
```

(The Starlight docs site lives in a separate `kide-cms-docs` repo, not inside this project.)

## Commands

```bash
pnpm dev              # start dev server foreground (auto-generates schema + pushes DB)

# Background dev server (Astro 7) — preferred when working as an agent: it blocks
# until the server is ready (schema gen + DB push finish before it detaches), prints
# the URL + PID, then detaches. A lockfile dedupes, so re-running returns the existing
# instance instead of spawning a second writer on data/cms.db.
pnpm exec astro dev --background    # start detached
pnpm exec astro dev status          # is a server already running?
pnpm exec astro dev logs --follow   # tail background server logs
pnpm exec astro dev stop            # stop the background server

# Testing against realistic content (not the barebone default): assembles a starter
# from starters/ into a self-contained sibling ../.preview/<starter>/ project (own
# node_modules — no symlinks back here, see the script header for why), seeds it,
# runs it on a fixed port (default 4326), then keeps watching this repo — saved
# core/admin/starter edits sync into the preview live (collection changes also
# re-push its schema). Content and any admin account persist; deleted files
# linger until --fresh.
pnpm dev:preview [starter] [--fresh] [--port=N]   # --fresh = full reset, clean DB

pnpm build            # production build
pnpm preview          # preview production build
pnpm check            # astro check (types) + eslint (lint)
pnpm test             # vitest (unit + generator golden + in-memory DB integration)
KIDE_TEST_DIALECT=postgres pnpm exec vitest run src/cms/core/__tests__   # the core suites on Postgres (PGlite)
pnpm format           # prettier --write .
pnpm cms:generate     # regenerate src/cms/.generated/ from cms.config.ts
pnpm cms:admin        # create an admin user from CLI
pnpm cms:describe     # write .kide/model.json + MODEL.md (the migration model manifest)
pnpm cms:upgrade      # in embedded/ejected client projects: prepare/apply a release-tag core upgrade packet
pnpm cms:restore      # restore files from the latest upgrade backup
pnpm verify:pack      # assert the @kidecms/core publish manifest ships only managed files
pnpm verify:package   # assemble a package-mode project from HEAD, build+boot it, test eject
node scripts/verify-postgres.mjs   # package-mode Postgres project (adapters/postgres) on a real server: push, migrate, build, boot, requests
                      # uses KIDE_VERIFY_POSTGRES_URL, else a throwaway docker postgres:17 container
pnpm verify:starters  # assemble each starters/* overlay, check+seed+build it
node scripts/verify-scaffold.mjs   # real create-kide-app for every starter × mode × target (--database=postgres needs Postgres on :5432 or CMS_DATABASE_URL), then `pnpm dev` + first request
                                  # flags: --starter= --mode= --target= --database=  env: KIDE_SCAFFOLDER=<local index.js>
node scripts/verify-sveltekit.mjs  # assemble the SvelteKit target (adapters/sveltekit), check+build+boot it, drive real requests
                                  # flags: --starter=marketing  --target=cloudflare  --mode=package
```

All `cms:*` scripts run through the `kide` bin (`src/cms/internals/cli.mjs`), which works identically in embedded and package mode. `kide eject` converts a package-mode project to embedded (one-way).

> **Migrating content in?** Read `AGENTS.md` (repo root) and run the `/migrate` skill. The short version: `pnpm cms:describe` → read `MODEL.md` → write an importer that matches the value shapes → `createCmsContext().load(items, { dryRun: true })` to validate → import → verify.

> **Upgrading a scaffolded client project?** Package mode: `pnpm add @kidecms/core@latest`, then check the CHANGELOG for schema changes (`pnpm cms:push`) and the rare project-owned-file change — there is no packet flow and no `.kide-version`. Embedded/ejected projects: run `pnpm cms:upgrade <target-tag>` from the client project. It reads `.kide-version`, writes `.kide/upgrade/<from>-to-<to>/`, applies only managed runtime paths when the worktree is clean, and leaves project-sensitive files in `careful-review.patch`. Claude/Codex/Cursor should read `agent-instructions.md` from that packet and finish the merge from there. If no local agent exists, the packet is still complete for manual review. To abandon an upgrade attempt, run `pnpm cms:restore` or preview with `pnpm cms:restore --dry-run`.

## Deployment

The default adapter (`node({ mode: "standalone" })`) serves built assets with no compression — fine when a CDN or reverse proxy (Cloudflare, Vercel, nginx) sits in front and handles gzip/brotli itself. If you're deploying straight onto a bare VM/Node process with nothing in front, that gap is real: uncompressed CSS/JS bundles cost real mobile Lighthouse performance score (seen ~70 vs ~92 in one project after fixing).

Fix: switch to `node({ mode: "middleware" })` and wrap the exported `handler` in a tiny Express server with `compression()` + `express.static` (long `Cache-Control: immutable` on hashed `_astro/*` assets). This is also the pattern this adapter's own test suite uses (see its `express`/`fastify` devDependencies) — it's not a workaround, it's the intended integration point for custom middleware. Keep `standalone` mode as the default for new projects; only make this switch when the actual deploy target has no compression layer of its own.

## Integrations (durable tasks)

`src/cms/core/tasks.ts` implements an outbox-style task queue: the `cms_outbox` table is the queue, `enqueueTask()` is an INSERT, and `drainTasks()` claims due rows with an optimistic lease (CAS on `attempts`) and runs handlers registered in `cms.config.ts` under `integrations.tasks`. Handler contract: **throw to retry** (backoff `30s × 2^(n-1)`, `failed` after `maxAttempts`, default 5), **return to complete**. Delivery is at-least-once — handlers must tolerate re-runs. Recurring work goes in `integrations.schedules` (`{ task, payload?, everyMinutes }`), evaluated on each tick. Once a row is enqueued, delivery is durable — but the enqueue itself is not wrapped in the same DB transaction as the content write that triggers it (e.g. `dispatchWebhooks`), so an enqueue failure (rare — a DB error at that moment) is logged and the event is lost rather than retried.

Triggering: `GET/POST /api/cms/cron/tasks` (guarded by `Bearer ${CRON_SECRET}`; unset means open in dev, 401 in a production build) runs tick → drain → prune. Read the secret with `readEnv()`, never `import.meta.env` — the latter is inlined at build time, which bakes the secret into `dist/` and leaves the check permanently disabled for anyone who sets it in the deploy environment instead. Point an external cron (or a `setInterval` in a long-lived Node server) at it; on Cloudflare the synthesized Worker `scheduled()` handler already hits it. Inbound webhooks: `POST /api/cms/webhooks/[provider]` verifies an HMAC-SHA256 hex signature (`x-webhook-signature`, secret from env `WEBHOOK_SECRET_<PROVIDER>`; hyphens map to underscores) and enqueues a `webhook.<provider>` task — register a handler of that name to consume it. Userland API: `cms.tasks.enqueue/drain/tick/prune`.

Keep provider-specific code (API clients, sync logic, read models) in the app (`src/lib/`), not in `src/cms/core/` — the CMS layer stays provider-neutral.

**Handlers that use the generated cms API must be registered with a dynamic import** — e.g. `"my.task": () => import("@/lib/handler").then((mod) => mod.run())`. A static import creates a module cycle (cms.config.ts → handler → generated api → cms.config.ts); `createCms` fails fast with a diagnosis when this happens.

## Admin auth (Better Auth)

`core/auth-engine.ts` turns `admin.auth` into Better Auth options (`buildAdminAuthOptions`) — the generator reads the table layout from the same function, so plugin tables land in `.generated/schema.ts` as `cms_auth_*` and Better Auth's user fields as `_auth*` columns on `cms_users`. At runtime Better Auth reads and writes through an in-memory drizzle view of those tables (`id` ↔ `_id`, ISO-text dates ↔ `Date`); instances are cached per public origin (`getAdminAuth(request)`). Kide's own routes (`routes/api/auth/*`) keep the UX, rate limits and audit and call `auth.api.*` server-side; `routes/api/auth/[...all].ts` forwards only an allowlist of Better Auth endpoints (OAuth callbacks, two-factor, passkeys). Passwords live in credential accounts, never on the users row — always write them through the users collection API or `setCredentialPassword`. Kide creates admin users itself; Better Auth may only create SSO users with `provisioning: "jit"` (enforced in `databaseHooks.user.create.before`). Production needs `KIDE_SECRET`.

## Validation (IMPORTANT)

After code changes, ALWAYS run:

1. `pnpm check` — runs `astro check` (Node profile), `tsc -p tsconfig.cloudflare.json` (Cloudflare profile), and `eslint .`. Fix all errors before considering the task done.
2. `pnpm test` — All tests must pass. Add tests when changing `src/cms/core/`.
3. `pnpm format` — Must be the very last step.

If the change touches `src/cms/platform/`, `src/cms/middleware/`, or the request-scope/task-queue machinery, also run:

4. `pnpm test:workers` — runs `*.workers.test.ts` in the real Cloudflare Worker runtime (workerd + miniflare). Catches lifecycle/binding bugs a build can't.
5. `pnpm verify:cloudflare` — assembles the Cloudflare target and boots the real worker (`wrangler dev`), driving setup/login through it. Slower; run before considering runtime-boundary changes done.

## Key Files

| File                               | Purpose                                               |
| ---------------------------------- | ----------------------------------------------------- |
| `src/cms/cms.config.ts`            | Top-level CMS config — collections, admin, locales    |
| `src/cms/collections/`             | Collection schemas                                    |
| `src/cms/adapters/`                | Project-specific db / email / storage adapters        |
| `src/cms/internals/`               | Thin runner scripts (runtime wiring, generator, etc.) |
| `src/cms/internals/integration.ts` | Astro integration (catch-all routes, middleware, dev) |
| `src/cms/internals/vite-plugin.ts` | Host-neutral Vite setup + admin browser bundle        |
| `src/cms/core/`                    | CMS runtime library (edit to change behavior)         |
| `src/cms/admin/`                   | Admin UI components, layouts, styles                  |
| `src/cms/routes/`                  | Admin pages + API routes; `table.ts` is the route map |
| `src/cms/middleware/`              | Request middleware (auth, CSRF, request scope)        |
| `src/cms/client/`                  | Browser-side live-preview client                      |

## Dual-Distribution Guardrails

The two modes share one source, so source drift is impossible by construction. What CAN rot is the **boundary** between Kide-owned runtime dirs and project-owned files — package mode depends on it. When changing anything here:

- **Never introduce package-only or embedded-only CMS behavior.** If code needs to know which mode it's running in, the design is wrong — fix the boundary instead.
- **Treat project-owned files as public API.** Changes to `cms.config.ts`'s shape, `runtime.ts` wiring, adapter signatures, `fields/` conventions, or root configs land in every package-mode user's `careful-review.patch` — that's a breaking change even when everything compiles. Prefer designs that keep the change inside the package. Quality metric: outside major versions, package users should upgrade with **only a dependency bump** (empty careful-review.patch) almost always.
- **Keep the boundary small and stable.** New user extension points need a strong reason. Adding/moving a managed dir means updating every copy of the boundary: the classification in `internals/upgrade.ts`, the `files` whitelist in `src/cms/package.json`, `MANAGED_DIRS` in `internals/eject.ts`, `scripts/verify-package-mode.mjs`, `scripts/verify-pack.mjs`, and `create-kide-app/index.js` (separate repo). Grep for `MANAGED` to find them all.
- **One coordinated release.** The git tag, root `package.json` version, and `src/cms/package.json` version move together; the npm artifact and the template tag are the same source at the same commit (the release workflow enforces the version match).
- **Test the full matrix before release**: embedded (`check`, `test`, `test:workers`, and `test` on Postgres) × package (`verify:pack`, `verify:package`) × Postgres (`scripts/verify-postgres.mjs`) × Cloudflare (`verify:cloudflare`). The release workflow runs all of it — never bypass with a manual publish.
- **Eject stays boring, explicit, and one-way.** No clever flags, no partial ejects, no undo.
- **Embedded users keep receiving upgrade packets.** Ownership is not abandonment — keep `upgrade.ts`'s path classification current as the tree evolves.

## Rules

- Use **pnpm** for all package management and scripts (`pnpm install`, `pnpm add`, `pnpm exec`, etc.). Do not use npm or yarn.
- Never edit `src/cms/.generated/` files — they're overwritten on every generation.
- DB columns use `snake_case`, TS fields use `camelCase`. System fields prefixed with `_`.
- Rich text is JSON AST, never HTML or Markdown in storage.
- Admin styles use shadcn CSS variables. Public site uses plain Tailwind colors — no shared styles.
- `labelField` on collections controls display name (fallback: title → name → first text field).
- Always query content through the typed local API (`cms.posts.findOne()`, `cms.pages.find()`, etc.) — never bypass it with raw DB queries or untyped wrappers.
- Routes in `src/cms/routes/` import app-specific code via `virtual:kide/*` modules (resolved by the integration's Vite aliases). Userland (`src/pages/`, `src/layouts/`, `src/components/`) imports the CMS via the package name — virtual is the one-way core → user contract, don't use it in userland.
- Import boundaries: userland and project-owned CMS files (cms.config, collections, adapters, runtime.ts) import the CMS library as `@kidecms/core` (never `@/cms/core` and never deep relative paths into managed dirs). Managed package code (`core/`, `admin/`, `routes/`, `middleware/`, `client/`, `platform/`, `internals/`) uses **relative imports internally** and must never import project files except via `virtual:kide/*` (Vite-land) or `internals/project.ts` cwd-loaders (script-land). The `@/*` alias is for userland's own files (e.g. `@/cms/.generated/api`, `@/components/...`).
- Use the `cn()` utility for conditional class names — never use template literal interpolation for className. Inside admin code import it relatively (`../lib/utils`); in project-side custom fields use `@kidecms/core/admin/lib/utils`.
- **Editing another document from inside an edit form goes in a right-side sheet, never a new tab.** The pattern: a `Sheet` holding an iframe of that document's own admin page with `?_embed=1` (`AdminLayout` drops the chrome), closed by the `cms:created` message the embedded form posts on a successful save (`admin/views/edit/EditScripts.tsx`), then re-fetch to refresh any label the caller caches. See `AssetEditSheet.tsx`, `SharedSectionEditSheet.tsx`, and RelationField's create sheet. A new tab drops the editor's thread mid-edit with unsaved changes in the parent form. Judgment still applies — when the destination is a place the editor should feel they have _navigated to_ (leaving the current document behind), a real link is right.
- Prefer the Astro 7 **background dev server** (`pnpm exec astro dev --background`) over a foreground `pnpm dev`: it detaches once ready, dedupes via a lockfile, and is stoppable with `pnpm exec astro dev stop`. Either way, stop the server when you're done (`pnpm exec astro dev stop`, or kill the foreground process).

## Migrations & Bulk Import

Guidance for importing external content (e.g. a WordPress dump) or running one-off bulk maintenance. Stay on the typed local API and keep re-runs idempotent.

**1. Sync the schema.** After editing `collections/`, run:

```bash
pnpm cms:generate && pnpm cms:push
```

`cms:push` (`internals/push.ts`) applies the generated Drizzle schema to the local SQLite DB without a TTY for **additive** changes (new tables/columns) and skips the lazily-created FTS `cms_search_index*` tables (same intent as `drizzle.config`'s `tablesFilter`). A column **rename or drop** is ambiguous and drizzle-kit's resolver still needs a terminal — `cms:push` detects this and prints guidance: run `RECREATE=<slugs> pnpm cms:push` (or `--recreate=<slugs>`) to drop+recreate the named tables (plus their `_translations`/`_versions`) and re-run, DROP the affected table first (data loss, fine for a dev DB you're repopulating) and re-run, or hand-write a migration. For Cloudflare D1, keep using `drizzle-kit push` / wrangler.

**Postgres** (`database: { dialect: "postgres" }` in cms.config, Node only): the generator writes a `pg-core` schema (`export const dialect` tells the runtime), `adapters/db.ts` re-exports `platform/node/postgres`, and `CMS_DATABASE_URL` (or `DATABASE_URL`) is a `postgres://` URL. Dialect-specific SQL goes through `core/dialect.ts` (`isPostgres`, `executeSql`, `selectSql`); keep both branches covered by running the core suites on both (`KIDE_TEST_DIALECT=postgres`). Search uses LIKE plus `pg_trgm` (when installable) instead of FTS5, with the same fuzzy re-rank.

During normal feature work you rarely run this by hand: `pnpm dev` already pushes on boot and re-pushes whenever `cms.config.ts` or a file in `collections/` changes. `cms:push` is for when the dev server is **not** running. Two caveats when migrating:

- **Stop the dev server first.** It holds the same `data/cms.db`; running `cms:push` or an import script alongside it can throw `SQLITE_BUSY` / "database is locked" (WAL allows concurrent readers, not two writers). Check with `pnpm exec astro dev status` and stop it with `pnpm exec astro dev stop` before running `cms:push` or an importer.
- **Rename/drop is special.** The dev-start `drizzle-kit push --force` resolves an ambiguous rename as drop+add (data loss) when it has a TTY; `cms:push` can't resolve it headlessly and errors with guidance. Either run `RECREATE=<slugs> pnpm cms:push` (or `--recreate=<slugs>`) to drop+recreate the named tables (plus their `_translations`/`_versions`) and re-run, DROP the affected table first (fine for a dev DB you're repopulating) and re-run, or — to preserve data across a rename/restructure — hand-write a migration (`pnpm db:generate` then edit the SQL).

**2. Bootstrap a standalone script.** Use the helper instead of wiring the runtime by hand:

```ts
// scripts/import.ts  →  node --import tsx scripts/import.ts
import { createCmsContext } from "@kidecms/core/context";

const { cms, assets, reindex, flush, dispose } = await createCmsContext();
// … import work …
await reindex(); // build search once, at the end
await dispose(); // flush fire-and-forget tasks, then close the DB
```

**3. Bulk writes.** Pass a context flag to writes:

- `{ _system: true }` — bypass access rules (server-side / migration ops).
- `{ _skipSearch: true }` — skip the per-document search (re)indexing `create`/`deleteMany` would queue; call `reindex()` once afterwards. Always `await flush()` / `dispose()` before exit so queued search/audit tasks drain (don't `setTimeout`).
- `createMany(items, ctx)` exists but runs documents sequentially (full per-doc path).

**4. Wipe before re-import (idempotent).** `cms.<collection>.deleteMany(filter?, ctx)` removes all matching documents plus their translation/version/search rows; an empty filter clears the whole collection. It skips per-document `beforeDelete`/`afterDelete` hooks and webhooks unless the collection defines delete hooks (then it falls back to the per-doc path). Combine with caller-supplied deterministic `_id`s (`create({ _id, ... })`) so re-runs replace rather than duplicate.

**5. Slugs.** `fields.slug` defaults to `unique: true`. Imported hierarchical or bilingual content often **reuses slugs** across parents/locales — set `fields.slug({ unique: false })` on those collections (uniqueness is global, not scoped by parent/locale).

**6. Body content (`content` field).** A `content` value is `{ type: "root", children: [...] }` whose children interleave rich-text prose with inline component blocks `{ type: "block", blockType, fields }` (the stored discriminator is `"block"`, not the editor's `cmsBlock`). Build prose from HTML with `htmlToRichText(html)` (handles paragraph / heading / list / quote, and emits `{ type: "image", src, alt }` for `<img>`). The field stores any root document as-is — there is **no per-block validation** against the declared `blocks`, so the importer fully controls block shapes; declare the same block types on `fields.content({ blocks })` for the admin editor. Unknown block types render a placeholder in dev / nothing in prod (the renderers don't throw), so partially-migrated content never 500s.

**7. Images / assets.** Image fields store the asset **storagePath string** (`/uploads/<id>.<ext>`). Upload originals with `assets.upload(new File([bytes], filename, { type: mime }), { alt, dedupe: true })` and store the returned `storagePath`. Passing `{ dedupe: true }` makes uploads idempotent — `assets.upload` content-hashes the bytes and returns the existing asset on a repeat, so re-runs don't re-upload (no external `sourceId → storagePath` map needed).

**8. Translations.** The base-locale row holds the canonical fields; add other locales with `cms.<collection>.upsertTranslation(id, locale, translatableFields)` (only `translatable: true` fields are stored per locale). Declare locales in `cms.config.ts` (`locales.default` + `locales.supported`).

## Stack

Astro 7, React 19, Drizzle ORM (SQLite, D1 or Postgres), Zod, Tiptap, shadcn/ui, Tailwind CSS v4, Better Auth (admin sign-in; PBKDF2 password hashes), nanoid, Sharp (image optimization), pnpm, Node >=22.23.4

## Field Types

All fields share base options: `label`, `description`, `required`, `defaultValue`, `unique`, `translatable`, `condition`, `admin`, `access`.

| Field      | Type-specific options                                                                                                                                                                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `text`     | `maxLength?: number`                                                                                                                                                                                                                                                                                                                       |
| `slug`     | `from?: string` — field to auto-generate slug from                                                                                                                                                                                                                                                                                         |
| `email`    | _(base only)_                                                                                                                                                                                                                                                                                                                              |
| `number`   | _(base only)_                                                                                                                                                                                                                                                                                                                              |
| `boolean`  | _(base only)_                                                                                                                                                                                                                                                                                                                              |
| `date`     | _(base only)_                                                                                                                                                                                                                                                                                                                              |
| `select`   | `options: string[]` **(required)**                                                                                                                                                                                                                                                                                                         |
| `richText` | _(base only)_ — stored as JSON AST `{ type: "root", children: RichTextNode[] }`                                                                                                                                                                                                                                                            |
| `content`  | `blocks: Record<string, Record<string, FieldConfig>>` **(required)**, `fullscreen?: boolean` — rich text with inline component blocks; stored as JSON AST whose children may include `block` nodes                                                                                                                                         |
| `image`    | _(base only)_ — stores asset reference                                                                                                                                                                                                                                                                                                     |
| `relation` | `collection: string` **(required)**, `hasMany?: boolean`, `maxItems?: number` (hasMany cap, enforced on save + in the picker; hasMany selections render as drag-sortable rows — order is stored)                                                                                                                                           |
| `array`    | `of: FieldConfig` **(required)** — field config for each item; `maxItems?: number`                                                                                                                                                                                                                                                         |
| `json`     | `itemFields?: Record<string, FieldConfig>` — with `admin.component: "repeater"`, renders a typed repeater (array of objects) whose rows use these named sub-fields (text/select/boolean/image/richText/link — link gets the internal-link picker) instead of raw JSON; works both as a block sub-field and as a top-level collection field |
| `blocks`   | `types: Record<string, Record<string, FieldConfig>>` **(required)**, `shared?: boolean`                                                                                                                                                                                                                                                    |
| `color`    | _(base only)_ — stored as `text`, admin `component: "color"`                                                                                                                                                                                                                                                                               |
| `link`     | _(base only)_ — stored as `json`, admin `component: "link"`                                                                                                                                                                                                                                                                                |

`admin` sub-options: `component`, `placeholder`, `position` (`"content"` \| `"sidebar"`), `rows`, `help`, `hidden`, `colors?: ColorOption[]`, `group` (`string | { label, collapsible?: true | "collapsed" }` — consecutive fields sharing a group label render as one titled panel in the edit form; the object form makes it collapsible, and the browser remembers each panel's open/closed state per collection + group).

`condition`: `{ field: string; value: string | string[] | boolean }` — show/hide field based on another field's value.

`access`: `{ read?, update? }` — functions receiving `{ user, doc, operation, collection }`, return `boolean`.

## Virtual Modules

Routes in `src/cms/routes/` import app-specific code via `virtual:kide/*` aliases (resolved by the integration). Never import user files by path from core routes — use these modules.

| Module                          | Resolves to                            | Exports                                                                                                                         |
| ------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `virtual:kide/config`           | `src/cms/cms.config`                   | Default `CMSConfig`                                                                                                             |
| `virtual:kide/api`              | `src/cms/.generated/api`               | `{ cms }` — typed local API                                                                                                     |
| `virtual:kide/schema`           | `src/cms/.generated/schema`            | `{ cmsTables, cmsAuthSessions, cmsAuthAccounts, cmsRateLimits, … }` — Drizzle table map                                         |
| `virtual:kide/runtime`          | `src/cms/runtime`                      | Session, auth, assets, AI, locks, `createCms`                                                                                   |
| `virtual:kide/db`               | `src/cms/adapters/db`                  | `{ getDb }` — Drizzle instance                                                                                                  |
| `virtual:kide/email`            | `src/cms/adapters/email`               | `{ sendInviteEmail, sendPasswordResetEmail, sendFormSubmissionEmail, isEmailConfigured }`                                       |
| `virtual:kide/storage`          | `src/cms/adapters/storage`             | `{ putFile, getFile, getFileStream, deleteFile, resizeImage? }` — `resizeImage` only on the Cloudflare profile (Images binding) |
| `virtual:kide/content-renderer` | `src/components/ContentRenderer.astro` | Default Astro component                                                                                                         |
| `virtual:kide/block-renderer`   | `src/components/BlockRenderer.astro`   | Default Astro component                                                                                                         |
| `virtual:kide/admin-css`        | Generated `.kide/admin.css`            | Side-effect import (styles)                                                                                                     |
| `virtual:kide/custom-fields`    | Generated `.kide/custom-fields.ts`     | `{ customFields }` — custom admin field components                                                                              |
| `virtual:kide/admin-assets`     | `internals/vite-plugin.ts`             | Default `{ scripts, styles, inlineModules }` — the admin bundle's URLs (dev server or built `/_kide/*`)                         |

## Admin rendering (no Astro)

The admin does not use Astro pages. Every `/admin/*`, `/api/cms/*` and `/uploads/*` request goes through Kide's router (`routes/router.ts` + `routes/table.ts`, first match wins) behind `kideMiddleware` (`middleware/gate.ts`); Astro only injects catch-all endpoints (`routes/astro-endpoint.ts`) that hand over a `CmsContext`. SvelteKit uses `kideSvelteKit()` (`@kidecms/core/sveltekit`, Vite) plus the `handle` hook (`@kidecms/core/sveltekit/hooks`) — see `adapters/sveltekit/README.md`; other hosts build the same from `handleKideRequest` (`@kidecms/core/handler`) and `kide()` (`@kidecms/core/vite`). Generation and dev schema sync live in `internals/dev-tasks.ts`, shared by both host integrations.

- **The admin is one client-rendered React app** (`admin/app/AdminApp.tsx`): the first visit is server-rendered and hydrated as a single root; after that, admin links fetch the page's data as JSON (`x-kide-nav: 1`) and render it in the browser, keeping the shell mounted. Pages are `defineAppPage(load, resolveView)` (`admin/render/app-page.tsx`): `load` returns an `AppPayload` (`{ title, shell, view: { kind, data } }`) or a `Response`, answered as JSON for in-app navigation and as a full document otherwise.
- **Views are pure renders of plain data.** Each view has a server loader (`admin/views/*.load.ts`, may use `virtual:kide/*` and the `core` barrel) and a browser-safe render (`admin/views/*.tsx`, must not — import narrow `core/admin`, `core/define`, `core/values`). Precompute anything server-dependent in the loader (permissions, `formatDate` with the request timezone, labels); never pass functions, `Map`s/`Set`s or config that may hold secrets. Register a new view kind in `app/AdminApp.tsx` (`ViewKind`) and `app/views.ts` (lazy chunk).
- **Navigation and forms inside the app:** use `navigateTo` / `refreshPage` / `submitForm` (`admin/lib/navigate.ts`) instead of `location.assign`, `location.reload` or `form.submit()`. Plain post forms that redirect back into the admin opt in with `data-kide-submit`. Inside a sheet's iframe forms keep posting natively (the parent watches the frame's URL for `_toast=success`). The edit form's save/validation lives in `views/edit/EditScripts.tsx`.
- **Islands** (`admin/render/island.tsx`) are still how the non-app pages (sign-in, setup, invite, password reset, Astro custom admin pages) hydrate; inside the app root `<Island>` renders its component directly. The browser entry (`admin/client/entry.ts`) only imports the CSS and `./boot`: lazy chunks import shared code by URL, and the entry's URL carries a cache-busting query, so it must export nothing.
- **The browser bundle** is built by the host's Vite (`kide:admin-assets`) under fixed names `/_kide/admin.{js,css}` so the server build can link it without a manifest.
- Live preview renders the project's own renderers, so it is host-specific: `routes/api/preview/render.astro` (Astro) and `internals/sveltekit/preview.ts` (SvelteKit, a `hostRoutes` entry so Kide's `/api/cms/[collection]/[...path]` catch-all doesn't swallow it). Svelte renderers can't await, so their data comes from `resolveBlocks` / `resolveContent` (`core/render-data.ts`).
- Config-time entry points loaded by a host's Vite config must survive plain Node: `internals/sveltekit/index.mjs` loads the TypeScript plugin through `tsx`, because Node won't strip types under `node_modules/`.

## Live Preview Protocol

A per-document BroadcastChannel `"cms-preview:<collection>:<id>"` connects admin form → preview tab. The edit view stamps the key as `data-preview-channel` (read by `admin/lib/preview-channel.ts`) and links the preview as `?preview=<collection>:<id>`, so an editor only drives its own document's preview. The client script (`src/cms/client/preview.ts`) is auto-injected by the integration on every page; live updates activate only for a keyed `?preview=` (a bare `?preview` / `?preview=true` just shows drafts).

**Message shapes (admin → preview):**

| Sender                         | Shape                                  | Preview behavior                                      |
| ------------------------------ | -------------------------------------- | ----------------------------------------------------- |
| `UnsavedGuard` (form inputs)   | `{ field, value }`                     | Sets `textContent` on `[data-cms="{field}"]` elements |
| `RichTextEditor`               | `{ field, value, render: "richText" }` | POSTs to `/api/cms/preview/render`, sets `innerHTML`  |
| `BlockEditor`                  | `{ field, value, render: "blocks" }`   | POSTs to `/api/cms/preview/render`, sets `innerHTML`  |
| `EditScripts.tsx` (after save) | `{ type: "reload" }`                   | `location.reload()`                                   |

Public pages opt into preview by adding `data-cms="{fieldName}"` attributes to elements. The render endpoint (`routes/api/preview/render.astro`) is an Astro page partial, not a Container-API endpoint, so it works in production builds on every adapter — including Cloudflare Workers.

# Changelog

Notable changes to the Kide CMS template. Scaffolded projects record their source
release in `.kide-version` — diff your project against that tag to see what you've
changed, or against a newer tag to see what upstream has fixed since.

Format: [Keep a Changelog](https://keepachangelog.com). Versions are git tags
(`v<version>`) on this repo; `create-kide-app` scaffolds from the latest tag.

## [Unreleased]

## [0.48.1] - 2026-12-29

### Fixed

- Site search no longer lists a document twice when it is published right after it is created. Run `pnpm cms:reindex` once
  to clear duplicates already in the index.

## [0.48.0] - 2026-12-28

### Added

- `DocumentsDataTable` in custom views takes `bulkActions` (extra entries in the selection menu) and `onRowsDragStart` /
  `onRowsDragEnd` (draggable rows).
- `parentField` on a collection names the relation that holds a document's parent page. The admin's page addresses,
  previews, resolved links and site search then include the parents' slugs (`/company/careers`). In code:
  `await cms.meta.resolveRoute(collection, doc)`. Run `pnpm cms:reindex` after adding it to existing content.

### Fixed

- Site search no longer finds unpublished edits of a published document, or unpublished translations. Run
  `pnpm cms:reindex` once to clear what is already indexed.
- A long document name in a relation field no longer pushes the sidebar column off the screen.
- An image field's thumbnail is cropped around the image's focal point; it was always centred.
- Selecting text in the editor continues when the cursor leaves the field; it froze at the edge. Existing projects: run
  `pnpm update 'prosemirror-*' --depth 100`.
- Live preview works with a custom auth provider (`customAuth`); `?preview` was stripped from the URL.
- "Edit this page" opens the document in the language of the page, taken from `<html lang>`; it opened the language the
  editor last worked in.
- A read-only image field shows the picture, for example on a translation tab; it showed the file path.
- The editor heading follows the collection's label field while typing, not only a field called `title`. A singleton keeps
  its own name as the heading.

### Changed

- Selected documents in a relation field look like repeater rows: same background, text colour and spacing.

## [0.47.3] - 2026-12-22

### Fixed

- In development, edits to custom views show after a reload; the browser kept a pre-bundled copy until the dev
  server restarted.

### Changed

- Every sidebar group starts open; a group the user collapses stays collapsed, also after visiting one of its pages.

## [0.47.2] - 2026-12-22

### Added

- Custom views (`export const group` in `<name>.server.ts`) and `admin.nav` items (`group`) choose their sidebar group:
  a built-in one, a collection's or a new one. They default to Custom.

### Fixed

- Sidebar groups keep their open or closed state across admin navigation, and the Custom group starts open.

## [0.47.1] - 2026-12-22

### Added

- Admin UI components for project views and fields: `import { Button } from "@kidecms/core/ui/button"` (also badge,
  card, table, input, select, dialog and the rest of `admin/components/ui`).

### Fixed

- Postgres migrations are tracked in `drizzle.__kide_migrations`, so a host app's own Drizzle migrations on the same
  database no longer hide Kide's. Kide's rows in the old `drizzle.__drizzle_migrations` are carried over on the next
  `kide migrate`.
- Custom views stay in the sidebar on the Assets and Account pages.
- The admin stylesheet scans the project's `src/cms`, so Tailwind classes in custom views and fields always apply.
- `kide admin` keeps answers piped in from a script.
- Lists show `_publishedAt` as a formatted date, not an ISO string.

## [0.47.0] - 2026-12-22

### Added

- Custom admin views: `src/cms/views/<name>.tsx` renders at `/admin/<name>` inside the admin, with a sidebar entry. An
  optional `<name>.server.ts` exports `load` for its props, `actions` for `<form method="post" action="?/name">`, and
  `roles`, `label`, `icon` and `weight`.

### Changed

- Dependencies updated within their major versions: Astro 7.5, Better Auth 1.7.31, Tiptap 3.35, SvelteKit 3.6, Svelte
  5.63 and Vite 8.4, among others.

## [0.46.0] - 2026-12-22

### Removed

- **Breaking:** `cms:upgrade` and `cms:restore`, deprecated in 0.45. Ejected projects merge upstream changes by diffing
  release tags (`git diff v<from> v<to> -- src/cms`); `.kide-version` records the release they were ejected from.

### Changed

- Every index Kide creates is now named `cms_*`, like its tables, so Kide can share a Postgres database with an app
  whose own index names would collide (`auth_verifications_identifier_idx`, `pages_updated_idx`). `cms:push` renames
  them; projects with committed migrations run `pnpm db:generate` once.

### Added

- `findOne({ where })` filters on any field, including one named like a `findOne` option (`status`, `locale`,
  `availability`), which the flat form reads as the option: `findOne({ where: { status: "new" } })`.

### Fixed

- An array of select options is typed `Array<"a" | "b">`; it was `"a" | "b"[]`, which TypeScript reads as `"a"` or
  an array of `"b"`.
- The SvelteKit hook type-checks on SvelteKit 2 as well as 3.
- Kide's API routes no longer depend on the host app's `App.Locals` type.

## [0.45.0] - 2026-12-21

### Deprecated

- `cms:upgrade` and `cms:restore` (the upgrade packets for embedded projects) print a deprecation warning and will be
  removed in 0.46. Kide is installed as the `@kidecms/core` package; `kide eject` stays as a one-way exit for projects
  that need to change the runtime itself, and an ejected project merges upstream changes by diffing release tags.

### Changed

- `kide eject` no longer adds the `cms:upgrade` and `cms:restore` scripts.
- `create-kide-app` scaffolds package-mode projects only; the `--mode` flag is gone.

### Fixed

- On PostgreSQL, site search could skip creating its `pg_trgm` index when two documents were indexed at once, and fall
  back to scanning.

## [0.44.0] - 2026-12-21

### Added

- PostgreSQL support on Node.js. Set `database: { dialect: "postgres" }` in `cms.config.ts`, point
  `src/cms/adapters/db.ts` at `@kidecms/core/platform/node/postgres` and set `CMS_DATABASE_URL` (or `DATABASE_URL`).
  `cms:push`, migrations (`kide migrate`, `CMS_MIGRATE_ON_BOOT`), site search (with `pg_trgm` when available) and
  everything else work as on SQLite. `cms:push` only touches Kide's `cms_*` tables, so the CMS can share a database
  with your app. `create-kide-app` asks for the database on the Node target. Existing projects don't need to change
  anything.
- `CMS_DATABASE_POOL_SIZE` sets the PostgreSQL connection pool size (default 10).

### Fixed

- Site search with several words works on SQLite and D1. It used to fail with an FTS5 syntax error.

## [0.43.7] - 2026-12-21

### Fixed

- The rich text link dialog searches the linkable collections and uses their real URLs. It no longer expects `pages`
  and `posts` collections or a `/blog/` prefix ([#21](https://github.com/mhernesniemi/kide-cms/issues/21)).
- The collection API returns 404 for an unknown collection instead of a 500.

## [0.43.6] - 2026-12-10

### Changed

- New blank projects no longer cache `/` and `/blog/*` through `routeRules` in `astro.config.mjs`. The marketing
  starter sets `maxAge` on its own pages instead ([#17](https://github.com/mhernesniemi/kide-cms/issues/17)). Existing
  projects don't need to change anything.

## [0.43.5] - 2026-12-10

### Fixed

- Publishing a translation runs the collection's `beforePublish` and `afterPublish` hooks
  ([#18](https://github.com/mhernesniemi/kide-cms/issues/18)).
- New embedded Cloudflare projects start in `pnpm dev` again. Fresh installs that pick up Vite 8.4 failed with
  "Error during dependency optimization".

## [0.43.4] - 2026-11-25

### Fixed

- New embedded Cloudflare projects no longer fail their first admin page in `pnpm dev` with "Invalid hook call".

## [0.43.3] - 2026-11-25

### Fixed

- New Cloudflare projects using the npm package no longer fail their first request in `pnpm dev` with "runtime not
  initialized" ([#20](https://github.com/mhernesniemi/kide-cms/issues/20)).

## [0.43.2] - 2026-11-24

### Added

- The assets view shows a folder's subfolders as tiles above its assets. Click one to open it, or drop assets on it
  to move them there.

### Changed

- Kide is documented as the CMS for Astro. SvelteKit support stays in the runtime but is no longer advertised.

## [0.43.1] - 2026-11-22

### Fixed

- SvelteKit projects on Cloudflare resize images: the SvelteKit `wrangler.toml` now declares the Images binding
  (`[images] binding = "IMAGES"`), which the Astro adapter adds on its own. Existing SvelteKit Cloudflare projects:
  add those two lines to `wrangler.toml`.

### Changed

- The `@kidecms/core` README, `AGENTS.md` and the SvelteKit adapter notes describe Kide as the CMS for
  Vite-powered frameworks (Astro and SvelteKit) and name `KIDE_SECRET` as the production secret.

## [0.43.0] - 2026-11-22

### Added

- **SvelteKit support (new).** Kide now runs on Vite-powered frameworks: Astro and SvelteKit. A SvelteKit
  project adds `kideSvelteKit()` to `vite.config.ts` and `export { handle } from "@kidecms/core/sveltekit/hooks"`
  to `src/hooks.server.ts`; the rest of the CMS (collections, local API, admin, Node and Cloudflare targets) is
  shared, and public pages use SvelteKit's own routing. `create-kide-app` asks which framework to scaffold. See
  `adapters/sveltekit/README.md`.
- `@kidecms/core/vite` (`kide()`) and `@kidecms/core/handler` (`handleKideRequest`) for wiring Kide into other
  Vite hosts.
- **Asset folders:** the open folder's heading has a ⋯ menu (Rename, Move to…, Delete), folders can be moved
  into other folders, and dragging a selection of assets moves all of them.

### Changed

- **The admin is a single-page app.** The first visit is server-rendered; after that, navigation fetches only
  the next page's data and renders it in the browser, and saving updates the page in place. Astro projects need
  no changes. Embedded projects that edited admin views should port those edits: views are React (`.tsx`), split
  into a server loader (`admin/views/*.load.ts`) and a render (`admin/views/*.tsx`).
- Rich text and content fields show their content before the editor loads, instead of an empty box.
- The admin has its own favicon (Kide's mark, adapting to light and dark), and SvelteKit sites get the Svelte
  favicon; a project's `public/favicon.svg` is now only the public site's.
- Custom admin pages in Astro projects keep using `@kidecms/core/admin/layouts/AdminLayout.astro`.

### Fixed

- The asset edit sheet closes and refreshes after a save again.
- Delete and other dialogs no longer nest a button inside a button.

## [0.42.2] - 2026-11-22

### Changed

- **`MIGRATING.md` is gone from the project root.** The WordPress playbook ships with the importer as
  `node_modules/@kidecms/wordpress/PLAYBOOK.md` (`@kidecms/wordpress` 0.2.1); the generic `load()` notes
  are in `AGENTS.md`.

## [0.42.1] - 2026-11-22

### Fixed

- **`pnpm add` in embedded projects** works without `-w`: the scaffolded and ejected `pnpm-workspace.yaml`
  sets `ignoreWorkspaceRootCheck: true`. Existing embedded projects: add that line to their
  `pnpm-workspace.yaml`.

## [0.42.0] - 2026-11-22

### Breaking

- **The WordPress importer has its own command.** `kide import` is gone from core's CLI; run
  `pnpm exec kide-wp <command>` from `@kidecms/wordpress` 0.2.0 instead (`scout`, `sample`, `plan`, `apply`,
  `verify`, `check-live`, same flags). 0.41.0 also removed `@kidecms/core/importer`: mappings import
  `defineMapping` and `skipSource` from `@kidecms/wordpress`.

### Fixed

- **`.nvmrc`** pins Node 22.23.4, matching the `engines` minimum (was 22.23.0).

## [0.41.0] - 2026-11-21

### Added

- **`@kidecms/wordpress`:** the WordPress importer moved out of core into its own plugin package
  (`pnpm add -D @kidecms/wordpress`; mappings import from it instead of `@kidecms/core/importer`, and
  `kide import` runs it). It parses with WordPress's own `@wordpress/block-serialization-default-parser`,
  `@wordpress/shortcode` and `@wordpress/autop`.

- **Collection presets and standard blocks.** `presets.forms`, `presets.formSubmissions`, `presets.menus`,
  `presets.taxonomies` and `presets.redirects`, plus `standardBlocks()` (accordion, table, video, audio, embed, code, html, and `form` with `{ forms: true }`),
  from `@kidecms/core`. The marketing starter uses the presets instead of its own copies.
- **WordPress importer:**
  - Several mappings can share a source type, split by `filter` (posts into collections by category).
  - `ctx.menuItems`, `ctx.termTree` and `ctx.form` build menus, term trees and Gravity Forms.
  - Core details/table/video/audio/embed/html/media-text/cover/shortcode blocks, legacy `core-embed/*`, and
    Gravity Forms blocks and `[gravityform]` shortcodes convert without handlers.
  - `kide import --help` lists commands and flags; a drop list shared between mappings no longer reports
    patterns another mapping uses as stale; `url-change` records need no `drop` entries.
  - Shortcode handlers can return content nodes; block handlers get `b.children()` to build a parent
    block (a carousel) from its child blocks.
  - Internal links to documents whose route changed are rewritten to the new route.
  - Bedrock installs are detected.
  - Downloaded media is cached in `~/.cache/kide/import-media` (`KIDE_MEDIA_CACHE`), so re-runs and fresh
    projects don't fetch the source site again.

### Fixed

- **`cms:upgrade`** deletes files a release moved elsewhere; before, git rename detection left them in place.
- **WordPress importer:**
  - Files the source answers 4xx for no longer fail their documents on `apply`: the references are
    dropped and reported.
  - Reading a block's `innerHTML` alongside `inner()` no longer counts its text twice.
  - Media-modal and REST snapshots in block attributes, shortcode-like text in block JSON, Yoast scores
    and menu-item bookkeeping no longer need `drop` entries.
  - `verify` reads every locale the way the site serves it and flags empty fields and lost blocks.
  - Default ids are unique across sources (`wp-form-4`, `wp-redirect-3`; posts stay `wp-<id>`), and a
    duplicate id blocks the plan with the sources involved instead of crashing it. Imports of forms or
    redirects with the old default ids are recreated under the new ones on the next `apply`.
  - Gravity Forms Chained Selects keep every level; fields read in `filter` count as covered; the
    translation advice ignores fields that are empty in both languages; `check-live` credits text from
    documents a page embeds (forms) and no longer calls plugin output "drift".
- **WordPress importer (round 3):** `apply` refuses while the database schema is behind the config;
  core code/preformatted blocks keep their text verbatim (`code` block); markup-only blocks become an
  `html` block or a warning instead of vanishing; Polylang's per-language copies of one file count as
  one medium; empty ACF repeaters stage as `[]`; `ctx.termTree(src, { split: true })` and `termSlugs`
  split bundled terms; Gravity Forms CAPTCHA and page-break fields are left out; files the source
  answered 4xx for aren't retried until `apply --all`. `MenuItem` and `TermNode` are exported.
- **API:** `findById(id, { status })` reads collections without drafts instead of returning null.
- **WordPress importer (round 10):** inner content a block handler or auto-mapped block leaves out now
  fails the text check instead of vanishing at 100% recall; an auto-mapped block's saved markup needs no
  `drop`; taxonomy fields match terms whatever their spelling (`jobTitles` ← `job_title`).
- **WordPress importer (round 9):** a handler that reads `innerHTML` and converts pieces of it with
  `ctx.text`/`richText` gets that text counted once; a block's `heading`/`title` also fills from a heading
  nested in a group.
- **WordPress importer (round 8):** `b.auto()` gives a block handler the auto-mapped fields to spread and
  override; field names also match `<name>Id` / `<name>Url`; a media snapshot of a deleted attachment falls
  back to its URL.
- **API:** `meta.isTranslatableField` (used by the MCP translation tool) follows the same rule as storage, so
  translatable image, date, number, boolean and relation fields can be translated there too.
- **WordPress importer (round 7):** Yoast `%%…%%` default patterns aren't staged as SEO content; taxonomy
  fields match snake_case taxonomies (`jobTitle` ← `job_title`); script/style bodies aren't scanned for
  shortcodes; an empty `--uploads` folder falls back to downloading; each stale drop is reported once; core blocks without a built-in conversion map by name like plugin blocks;
  a block's unfilled repeater takes one row per child block and its unfilled heading/title its heading
  child's text; a 4xx at the source is cached (`.gone` in the media cache) so fresh projects don't ask again.
- **WordPress importer (round 6):** plugin blocks (not just ACF) map onto a same-named declared block from
  their attributes; `auto` leaves unresolved references out with a warning, turns post ids in link fields
  into reference links, drops empty rows, and falls back to same-named ACF meta; the plan drops redirects
  that point at themselves, hide a moved document's route or duplicate another; `--help` on any
  `kide import` subcommand only prints usage.
- **WordPress importer (round 5):** `ctx.auto(src)` fills a collection by field name and type (post columns,
  terms, Yoast SEO, ACF meta), and ACF blocks map onto the declared block of the same name; every internal
  URL value is rewritten to moved documents' routes, Redirection targets included; translations that
  leave a text field empty are reported; the profile shows each type's URL prefixes and nested URLs,
  collapses data-keyed objects, and lists attributes of core blocks without a built-in conversion.
- **WordPress importer (round 4):** the schema check compares the database with the config itself (the
  generated schema is stale too until `cms:push`); `verify` also flags translations the site serves with
  the original's value; `check-live` pages are cached in `~/.cache/kide/import-live` like media.
- **Translations:** a translation that clears a field (`null`, an empty rich-text/content document or
  `{}`) inherits the original instead of hiding it.
- **WordPress importer:** term names decode HTML entities, and so does the text check; media downloads
  allow 5 minutes per file.

## [0.40.0] - 2026-11-21

### Added

- **Mark a translation as up to date.** An outdated translation can be confirmed from the editor
  without changing it; new API `markTranslationCurrent(id, locale)`.

### Changed

- **Languages column** lists the original language first, set apart from its translations.

## [0.39.1] - 2026-11-19

### Fixed

- **Release publishing.** 0.39.0 was tagged but never reached npm; 0.39.1 is the same release, now
  published through npm Trusted Publishing. See 0.39.0 below for the changes.

## [0.39.0] - 2026-11-18

### Added

- **WordPress importer** (`pnpm exec kide import`, mappings via `@kidecms/core/importer`): scout a MySQL
  dump, map post types with `defineMapping`, then `plan` → `apply` → `verify` → `check-live`. Reads ACF,
  Gutenberg, Polylang/WPML, menus, Yoast permalinks, Gravity Forms and Redirection. `plan` blocks on
  unmapped fields, invalid values, missing references or media, bundled terms and lost text, and advises
  which fields to make translatable.
- **Per-language translation drafts.** In draft-enabled collections each translation has its own
  status: new translations start as drafts, edits to a published one stay off the site until it is
  published again. New API: `publishTranslation`, `unpublishTranslation`, `discardTranslationDraft`,
  `deleteTranslation`; `upsertTranslation` takes `_status: "published"`. Reads with `status: "any"`
  carry `_localeStates`, and translations saved before the original changed are flagged outdated.
- **`fields.taxonomy({ taxonomy, hasMany })`**: a term picker over a `taxonomies` document; `hasMany`
  stores an array of slugs.
- **Per-locale `pathPrefix`** (`{ en: "blogs", fi: "blogit" }`) and `documentRoute()`; routes, search and
  preview follow the document's language.

### Changed

- **Translation editing in the admin**: one layout for every language, shared fields disabled, empty
  fields show the original as placeholder, a language switcher with per-language status, a Languages
  column showing every language, "Missing <language>" filters for all languages, and a remembered
  working language.
- **Admin dates** default to `17 Nov 2026, 21:38` (`dateFormat: "en-GB"`), with relative times for the
  last 24 hours. List columns default to Updated only.
- **AI field actions** moved to a sparkle menu in the field's label row; AI stays off while
  `AI_API_KEY` is the `.env.example` placeholder.
- **`admin.icon`** accepts any Lucide icon name and warns about unknown ones.
- Empty translation fields fall back to the original, so `required` no longer applies to translations.

### Upgrade notes

- Package mode: `pnpm add @kidecms/core@latest`, then `pnpm cms:push`: translation tables gain
  `_status`, `_published`, `_updated_at` and `_source_hash`. Existing translations stay published.
- Code that calls `upsertTranslation` for published documents in draft-enabled collections should pass
  `_status: "published"` (or call `publishTranslation`); a new translation is otherwise a draft.
- Set `admin.dateFormat: "en-US"` to keep the previous date order.

## [0.38.0] - 2026-11-16

### Changed

- **Dependencies updated**, including Astro 7.4.12, `@astrojs/node` 11.1.13, `@astrojs/react` 7,
  Better Auth 1.7.23, Tiptap 3.34, AI SDK 7 (`ai`) with `@ai-sdk/openai` 4, and pnpm 10.34.9.
  The Astro and pnpm bumps fix published security advisories.
- **`better-sqlite3` 13 is supported.** The peer range is now `^12.0.0 || ^13.0.0`, so existing
  projects keep working on 12.

### Upgrade notes

- Package mode: `pnpm add @kidecms/core@latest`. Also bump `astro` to 7.4.12 or newer for the
  security fixes.

## [0.37.0] - 2026-11-16

### Changed

- **`KIDE_AUTH_SECRET` is now `KIDE_SECRET`.** It's Kide's one application secret, not only an
  auth setting. `KIDE_AUTH_SECRET` and `BETTER_AUTH_SECRET` still work as fallbacks, so existing
  deployments need no change; rename the variable when convenient. Keep the same value: a new
  one signs everyone out and breaks existing two-factor enrolments.

## [0.36.0] - 2026-10-27

### Changed

- **Node.js 22.23.4 or newer is required.** Astro 7.4.2 raised its minimum to the October 2026
  Node.js security release. Update Node before upgrading.
- **Dependencies bumped** within their current majors, including Astro 7.4.2, `@astrojs/node`
  11.1.9, Better Auth 1.7.14 and Tiptap 3.32.

### Fixed

- **Admin saves work when the Node adapter doesn't trust the `Host` header.** `@astrojs/node`
  11.1.7+ only trusts `Host` for domains in `security.allowedDomains` and otherwise reports the
  request URL as `localhost`, which made Kide's CSRF check reject same-origin admin requests.
  The check now accepts the browser's `Sec-Fetch-Site: same-origin` first, falling back to
  `Origin`/`Referer`.
- **`CMS_TRUSTED_ORIGIN` sets Astro's `security.allowedDomains`** when present at build time and
  the project hasn't configured its own, so `Astro.url` reports the real host behind a proxy.

## [0.35.1] - 2026-10-27

### Fixed

- **Embedded upgrades pass lint again.** The upgrade packet's `backup/` copies of managed files
  were linted by `eslint .`, so a backed-up `.mjs` file failed `pnpm check` after upgrading. The
  backup folder now carries its own ESLint config that ignores it. 0.35.0 was never published to
  npm because of this; 0.35.1 ships its changes.

## [0.35.0] - 2026-10-27

Node deploy features for container platforms. All opt-in through env vars; existing projects need
no changes.

### Added

- **Health endpoint.** `GET /api/cms/health` returns `200` when the database answers with the CMS
  schema in place, otherwise `503`. For deploy healthchecks and uptime monitors.
- **Migrations on Node.** `CMS_MIGRATE_ON_BOOT=1` applies the committed migrations in
  `src/cms/migrations/` (the same files D1 uses) on the first database connection, using only
  drizzle-orm. `kide migrate` applies them from the CLI, `kide migrate --baseline` marks them
  applied on a database synced with `cms:push`, and `kide migrate --check` fails CI when a schema
  change has no migration. `CMS_MIGRATIONS_DIR` overrides the folder.
- **In-process scheduler.** `CMS_SCHEDULER=1` runs scheduled publishing and background tasks every
  minute inside a long-running Node server, replacing an external cron.
- **`CMS_CACHE_DIR`** moves the resized-image cache (default `./.cms-cache`) to a persistent volume.

### Fixed

- **Overlapping schedulers publish once.** Each due document is claimed before it's published or
  unpublished, so two cron runs at the same time (e.g. old and new containers during a deploy) no
  longer fire hooks and webhooks twice.

## [0.34.0] - 2026-10-27

### Added

- **S3-compatible storage profile.** Uploads can live in any S3-compatible bucket (AWS S3, UpCloud
  Object Storage, Hetzner, MinIO, R2's S3 API): point `src/cms/adapters/storage.ts` at
  `@kidecms/core/platform/s3/storage` and set `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
  `S3_SECRET_ACCESS_KEY` (plus `S3_ENDPOINT` / `S3_REGION` / `S3_PREFIX` as needed). Opt-in;
  existing projects need no changes.

### Changed

- **Image resizing on Node reads originals through the storage adapter** instead of the uploads
  directory on disk, so resizing works with any adapter, including custom ones.

## [0.33.1] - 2026-10-20

### Fixed

- **Soft line breaks survive saving.** A Shift+Enter break in a rich-text or content field was
  dropped on save; it's now stored as `\n` in the text value (the shape `htmlToRichText` and
  `createRichTextFromPlainText` already produce) and rendered as `<br />`.
- **Pasted formatting the CMS can't store no longer vanishes on save.** The editors no longer enable
  underline, strike, inline code, code blocks or horizontal rules, so pasted or shortcut-typed
  formatting falls back to plain text. Pasted code blocks previously lost their text entirely.

## [0.33.0] - 2026-10-13

### Fixed

- **Scheduled end dates survive publishing.** `publish()` cleared `_unpublishAt`, so a document
  scheduled with both a start and an end date lost its end date when the publish cron published
  it, and never unpublished. Publishing re-edits of a live document no longer drops a pending end
  date either. An end date that has already passed is still cleared.

### Changed

- **The admin hides actions the access rules refuse.** A document the collection's `update` rule
  denies renders read-only with no Save button; Delete and Duplicate (on the edit page and in list
  row and bulk menus) follow the `delete` and `create` rules. Previously they showed and failed on
  the server.
- **Read-only repeaters render as a table.** A read-only `fields.json({ admin: { component:
"repeater" } })` shows its rows with `itemFields` labels instead of raw JSON.
- **Generated files import only what they use,** so `schema.ts` and `types.ts` no longer trip
  `no-unused-vars` in projects that lint `.generated/`.

### Added

- **Fuller generated API types:** a `CmsContext` type (now including `cache` and `_skipSearch`),
  `deleteMany(where)` on every collection, and `cms.tasks` (`enqueue`, `drain`, `tick`, `prune`).
- **Typed scripts:** `createCmsContext<typeof import("@/cms/.generated/api").cms>()` returns typed
  collection APIs instead of an untyped `cms`.
- **AGENTS.md: "Building an app on Kide"** — collections-only data, admin-only auth, public
  uploads, tenancy and `access.read`, background tasks and cron, and typed scripts.

## [0.32.0] - 2026-10-06

### Added

- **`where` operators in `find`, `findOne`, `count` and `deleteMany`.** A plain value is still
  equality; an object applies operators. Scalar fields take `ne`, `gt`, `gte`, `lt`, `lte`, `in`,
  `notIn` (`{ startDate: { gte: today } }`, `{ category: { in: ["news", "guides"] } }`); `hasMany`
  relations and `array` fields take `contains`, `in` (has any of) and `notIn` (has none of)
  (`{ tags: { contains: tagId } }`). Translatable fields match their translated value under
  `locale`. Operators on fields behind a field-level `read` rule, and on internal columns, require
  `_system`. Mistakes throw instead of matching nothing — including an empty operator object, so a
  `deleteMany({ ids: { in: undefined } })` can't widen into "delete everything". The same syntax
  works in the REST `where` query param and the MCP list/count tools. On Cloudflare D1 keep
  `in`/`notIn` lists under about 45 values (D1 caps a query at 100 bound values).

### Fixed

- **Published reads no longer filter on unpublished edits.** While a published document had pending
  draft edits, `find`/`findOne`/`count` matched `where`, `search` and `sort` against the draft values
  but returned the published ones — a post re-categorised in a draft showed up (with its old
  content) under the new category on the live site. Published reads now filter, search and sort on
  the published values.
- **Reads no longer expose read-restricted fields through the draft snapshot.** The raw `_published`
  snapshot returned with documents that have pending edits included fields the caller's field-level
  `read` rule hides; those fields are now stripped from it as well.

### Changed

- **Schema: one new index per drafts-enabled collection** (`<slug>_pending_idx` on `_published`),
  so published lookups like `findOne({ slug })` stay index-driven. Only documents with pending
  edits have a non-null snapshot, so it stays small.
  Node projects pick it up automatically on `pnpm dev` / `pnpm cms:push`; Cloudflare D1 projects
  need a migration (`pnpm db:generate`, then apply it).
- `count({ where, locale })` now matches translatable fields per locale the same way `find` does,
  so list totals agree with the returned page.

## [0.31.1] - 2026-10-05

### Fixed

- **Forgot password no longer claims a link was sent when email isn't set up.** Without an email
  adapter, production hides the "Forgot password?" link and the page says reset by email isn't
  available; in development the reset link is printed in the dev server's terminal and the page
  says so.

## [0.31.0] - 2026-10-05

### Added

- **Admin sign-in runs on Better Auth.** Kide keeps its users collection, roles, schema and
  screens; Better Auth handles the sign-in methods. All configured in `admin.auth`:
  - **Single sign-on** — `sso.providers` with `type: "microsoft"` (single-tenant Entra ID),
    `"google"` or any `"oidc"` issuer (Okta, Keycloak, Auth0, Authentik, Idura, …). Invite-only by
    default (SSO links to existing Kide users); `provisioning: "jit"` creates users from
    `allowedDomains`, and `mapRole` sets the role from ID-token claims on every sign-in.
  - **Authenticator apps** — `mfa.totp` adds TOTP with backup codes and "trust this device";
    `mfa.require` (`true` or a list of roles) makes password users enroll before entering the admin.
  - **Passkeys** — `mfa.passkeys`.
  - `sessionDays`, and `betterAuth: (options) => options` to add anything Kide doesn't wrap —
    endpoints of added plugins are served under `/api/cms/auth/`.
- **SSO offboarding.** SSO users are re-checked with their identity provider every
  `sso.verifyEveryMinutes` (default 60) through a background token refresh. When the provider
  refuses (account disabled or deleted), every session of that user ends immediately; outages don't
  sign anyone out. Users at a provider's `allowedDomains` must sign in through it (`enforce`,
  default true): no password sign-in, reset or password invite for them. Roles from `mapRole` also
  re-sync on each re-check.
- **Account & security page** (`/admin/account`, from the user menu): change password, set up an
  authenticator app, manage passkeys, see linked SSO accounts, sign out other devices.

### Changed

- **`KIDE_AUTH_SECRET` is required in production** — it signs session cookies (generate with
  `openssl rand -base64 32`). Without it, admin sign-in fails with a message naming the variable.
- **Everyone signs in again once after upgrading**: sessions moved to Better Auth.
- On first use, existing password hashes move from `users.password` to credential accounts, user
  emails are lowercased (sign-in matches lowercase), and existing users are marked email-verified so
  SSO can link to them. No action needed; the old column is left empty.
- A completed password reset now sends the user to the sign-in page instead of signing them in, so
  a second factor still applies. SSO-only accounts get no reset link.
- Changing a password through the users collection ends that user's sessions.
- `admin.auth`: `provider` is `"local"` or a custom provider object; the stub values `"better-auth"`
  and `"workos"`, and `workos`, `advanced`, `password.emailVerification` and `mfa.backupCodes` are
  gone (they never did anything). SSO provider entries have new, typed shapes.

### Upgrading

- `pnpm add @kidecms/core@latest` (or `pnpm cms:upgrade <tag>`), then `pnpm cms:generate && pnpm cms:push`
  on Node — the schema change is additive. On Cloudflare D1, generate and apply a migration.
- Set `KIDE_AUTH_SECRET` in every deployed environment before deploying.
- `createSession`, `validateSession`, `destroySession`, `setSessionCookie`, `clearSessionCookie`
  and the password-reset helpers still export (so `runtime.ts` keeps compiling) but throw when
  called; use `getSessionUser(request)` / `getAdminAuth(request).api`.

## [0.30.1] - 2026-10-05

0.30.0 was tagged but never published — its release checks failed. This is the same release
plus the fix below.

### Fixed

- **Embedded upgrades now install the runtime's new dependencies.** `pnpm cms:upgrade` applies
  `src/cms/package.json` (the `@kidecms/core` manifest) together with the rest of the managed
  runtime. Before, a release that bumped a runtime dependency — 0.30.0's Tiptap update — left
  upgraded embedded projects with mismatched packages that failed to build.

## [0.30.0] - 2026-09-20

### Added

- **A `blocks` field can sit inside a block.** Block sub-fields of type `blocks` render the block
  editor itself — typed "+ Text / + Image / + Video" buttons, one set of fields per item — instead of
  a raw JSON textarea. It replaces the pattern of a repeater row carrying every possible field at
  once, where each row showed an image picker, a rich-text editor and a video field and the editor
  had to know which ones mattered (a two-column layout block ended up four levels deep).
- **Language filter in list views.** Multilingual collections get an "All languages / In Finnish /
  Missing English" dropdown in the table toolbar. `In <language>` lists the documents that exist in
  it and shows their titles in that language; `Missing <language>` is the translation to-do list, and
  opens each row on that language's tab. The choice lives in the URL (`?lang=en`), so it survives
  sorting, searching and paging. Single-language projects see nothing new.
- **`availability: "missing"`** on `find`/`count` (and the MCP list/count tools): the complement of
  `"exact"` — documents that don't exist in a locale yet.
- **Form fields: `tel`, `number` and `radio`.** The submit route validates a number against its
  `min`/`max` and a radio against its declared options, and the marketing starter's form collection
  and renderer cover all three.
- **"Change language…" in the document menu**, for the rare case of a document saved under the wrong
  language. Offered only while no translation exists, which is the only case the API accepts.

### Fixed

- **Admin editors no longer fail to load when the project shares a UI library with the admin.** A
  project that installed its own copy of `@base-ui/react`, `lucide-react` or another admin
  dependency (typically by adding shadcn/ui components to the public site) ended up with two copies
  under one specifier. Vite then re-bundled dependencies in a loop, answered with 504 "Outdated
  Optimize Dep", and the content editor, link and select fields never hydrated — every body looked
  empty although the data was intact. When the project's copy is inside the range the admin
  declares, the integration now dedupes to it; when it isn't, dev start logs a warning naming each
  package and the `pnpm add` that aligns it.
- **A failed editor load is visible.** If an admin editor doesn't hydrate, the edit page shows a
  notice that the fields may look empty but the content is safe, with the fix in dev
  (`pnpm dev:clean`, check the duplicate-package warning), instead of silently rendering blank fields.
- **`dev:preview` refuses to run twice.** A second run for the same starter (or anything holding its
  port) stopped with `ENOTEMPTY` while the first preview kept syncing files into the directory it was
  deleting. It now names the process to stop, and cleans up its pid file on exit.
- **Unrecognised `admin.icon` names** fall back to the default Layers icon instead of a grid, so a
  typo looks like a missing icon rather than a different one. Same for custom nav items.

### Changed

- **Saving no longer reloads the edit page.** A successful save or publish swaps in just the parts
  that can change — title and status, header actions, review bar, unsaved-changes guard, sidebar info
  — from the response the request already returned, and shows its toast. Expanded blocks, scroll
  position, cursor and undo history all survive, and the server renders the page once per save
  instead of twice. New documents, translations, other actions, a server-side value rewrite (an
  auto-derived slug) or any unexpected error still fall back to a full reload.
- **Checkboxes put their label next to the box** instead of a label above and the words "true" /
  "false" beside it.
- **Content language moved out of the sidebar.** The language a document is written in is no longer a
  permanent select next to the slug: the top switcher is the one language control, its original
  language is marked, and new documents choose a language until the first save. The language buttons
  are now one segmented control rather than a ring on one button and a dashed border on another.
- **More room inside blocks.** Fields in a block sit 24px apart (matching grouped panels on the main
  form) and repeater rows 20px, instead of 16px and 12px. Collapsed blocks and rows preview their
  rich text, or the image file name when there is no text, rather than showing only the type.
- **Dependencies bumped**, including `lucide-react` 0.577 → 1.47 and `@base-ui/react` 1.3 → 1.8, so
  the admin matches what current shadcn/ui installs into projects. Cloudflare projects now pin
  `wrangler ^4.134.0`, the version `@cloudflare/vite-plugin` requires — the older pin failed the
  build with a peer-dependency error.

## [0.29.3] - 2026-09-18

### Fixed

- **Sidebar meta stays readable when the sidebar is not a column.** Below `lg` the sidebar stacks
  full width, and the `Info` rows and `Referenced by` entries pushed their label and value to
  opposite edges of the whole form — most visible in an embedded edit sheet. The pair now sits
  together when stacked; the two-column view is unchanged.

### Changed

- **Expanding a content field into fullscreen puts the caret in the editor.** Entering fullscreen is
  an explicit "I want to write" gesture; it took a second click to start typing.

## [0.29.2] - 2026-09-18

### Changed

- **Editing a shared section happens in a side panel.** "Edit source" on a shared block opened the
  section's admin page in a new tab, dropping the editor's thread mid-edit with unsaved changes in
  the parent form. It now opens the same page in a right-side sheet (the pattern asset editing and
  relation "create new" already use), closes on save, and refreshes the title the referencing block
  caches. The button's icon changed from an external-link arrow to a pencil to match.
- **Document pickers size to their contents.** The search popover was pinned to the trigger width,
  so in a cramped trigger — a menu item row, say — every result truncated after a few words. The
  trigger width is now a floor: the popover grows to fit titles up to 28rem and clamps to the
  viewport.

### Fixed

- **Truncated titles are readable on hover.** Document search results, the picker trigger, and
  menu/taxonomy tree rows carry the full text as a tooltip on the whole row rather than nothing at
  all.
- **A deleted shared section no longer strands the blocks that reference it.** Detaching fetched the
  source, got a 404, and dead-ended in an alert, leaving a block that could be neither detached nor
  understood. The block now resolves its reference, says the section has been deleted, and offers
  removing itself — detach is hidden, since there is no source left to copy from.

## [0.29.1] - 2026-09-18

### Changed

- **Adding taxonomy terms reads as adding, not filtering.** The field above the term list sat where
  a filter box normally sits and gave no sign it created terms, while a second `Add term` button
  below competed with it. The row now carries a `+` icon and an `Under: <parent>` select, the
  duplicate button is gone, and the empty state points at the row.

## [0.29.0] - 2026-09-17

### Added

- **`linkable` collection option.** Collections that have a `slug` but no public page of their own —
  a `forms` collection, say — set `linkable: false` to stay out of the internal-link pickers.
  Previously the only exclusions were a hardcoded core denylist, so a project collection could not
  opt out and showed up as a link target that resolves to nothing.
- **Shared sections in the marketing starter.** It now registers a `shared-sections` collection and
  seeds a "Contact CTA" that the About page inserts by reference, so the starter demonstrates
  editing a section once and having it update everywhere.

### Changed

- **Link fields store the mode they were authored in.** `fields.link()` and menu items offer
  **Choose page** (a document picker, storing `docId` + `collection`) and **Type URL** (a
  hand-written site path or absolute URL), stored as `type: "reference" | "custom"`. The mode used
  to be re-guessed from a leading `/`, so a hand-typed `/contact` came back as a document reference
  with no document behind it. Existing values are read by inference — one carrying a document is a
  reference, anything else is a custom URL — so no content needs migrating.
- The marketing starter's `cta` block takes a `button` link field instead of free-text
  `buttonLabel` + `buttonHref`.

### Fixed

- **Duplicate taxonomy term slugs.** A term's slug is what documents store, so two terms sharing one
  were indistinguishable: posts filed under the second showed as the first, and filtering returned
  both. The term editor now keeps slugs unique within the tree (`news`, `news-2`) and flags a typed
  collision before it is saved.
- **"Save as shared section" in projects with no `shared-sections` collection.** The action was
  offered on every block field and failed on POST. It is now hidden unless the collection is
  registered and the editor may write to it; Detach stays available on existing references.

## [0.28.1] - 2026-09-13

### Fixed

- **`pnpm test` failed out of the box in embedded projects.** A Cloudflare binding test read
  `adapters/cloudflare/wrangler.toml`, which only exists in this repo. It now checks the
  project's own `wrangler.toml` and skips on the Node target.

### Added

- CI runs each scaffolded starter's own `pnpm test`, and a weekly workflow scaffolds a project with
  the published `create-kide-app`, deploys it to Cloudflare, exercises the live site, and deletes
  everything it created (needs the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets).

## [0.28.0] - 2026-09-13

### Changed

- **Kide is now in beta.** The config, collection and field API, the local API, and the
  project-owned files are stable; breaking changes to them land only in minor releases with a
  **Breaking** changelog entry. What that covers, what may still change, and the criteria for
  1.0 are on the docs [Stability](https://docs.kide.dev/stability/) page.

### Added

- `scripts/verify-upgrade.mjs`, run in CI and before every publish:
  scaffolds a project from the previous release tag in both modes and upgrades it to HEAD.
  Package mode must end with only `package.json` and the lockfile changed; embedded mode runs
  `kide upgrade` and must produce a `careful-review.patch` that is a dependency bump only.
- `SECURITY.md` — how to report (GitHub private advisories) and the release policy. The threat
  model and the security-relevant defaults are on the docs [Security](https://docs.kide.dev/security/) page.
- `CMS_TRUSTED_ORIGIN` is now also used for the links in password-reset and invite emails and
  for the SSO `redirect_uri` (`publicOrigin()` in `core/http.ts`). Set it in production.
- **Edit an image without leaving the document.** Clicking an image field's thumbnail, or
  **Edit** on an inline image in rich text and content fields, opens the asset's edit view in a
  side panel instead of a new tab. Saving closes the panel; deleting the asset there also clears
  the field or removes the inline image.

### Fixed

- **Password-reset and invite links trusted the `Host` header.** On the Node adapter
  `request.url` is built from the incoming `Host` unless Astro's `security.allowedDomains` is
  set, so a forged `Host` could put an attacker's domain in a victim's reset email. Links now
  use `CMS_TRUSTED_ORIGIN` when set.
- **`/api/cms/img` could read any object from a shared R2 bucket.** The public image route
  passed the path straight to the storage adapter; object stores accept any key. It now only
  serves `/uploads/<segments>` paths (no empty or dot segments) and returns 404 otherwise. The
  same guard applies to the admin alt-text endpoint.
- **Inbound webhook bodies were unbounded** before the signature was verified. Capped at 1 MB
  on the stream; 413 on overflow.
- Uploads are served with `X-Content-Type-Options: nosniff`, and SVGs (when a project allows
  them) with `Content-Security-Policy: sandbox`.
- Login no longer skips the password hash for unknown emails (timing-based user enumeration).
- Invite redirects encode the caller-supplied token.
- `?preview` responses carry `Cache-Control: no-store` for CDNs that cache HTML.
- **Custom `admin.uploads.allowedTypes` were rejected at upload.** Every type without a
  built-in signature check failed with "content does not match declared type", so the option
  could only narrow the defaults. Types Kide has no signature for are now accepted; their stored
  extension is still stripped of active-content extensions.
- **Inline images rendered the filename as alt text.** Inserting an image copied its filename into
  the node's `alt`, and the asset's own alt text was never used. Inline images now render the
  asset's alt text (the node's alt is a fallback, ignored when it is just the filename), and
  inserts no longer write the filename. Existing content is fixed without re-saving.
- The image field thumbnail in the admin is a plain square crop instead of following the focal point.

## [0.27.2] - 2026-09-13

### Fixed

- **Replace / Remove / alt text on an inline editor image work again in Chrome.** The image
  toolbar in rich text and content fields only renders while the editor is focused, and Chrome
  moves focus to a button on mousedown, before the click fires. That blur unmounted the toolbar
  under the pointer, so the click never landed and the selection just closed. The node view now
  ignores a blur whose focus lands inside its own toolbar.

## [0.27.1] - 2026-09-13

### Fixed

- **Live preview no longer shows another document's content.** Every admin edit tab and every
  preview tab shared one `cms-preview` BroadcastChannel, and a preview tab that opened asked all
  editors to replay their unsaved values — so with a blog post open in the admin, `/about?preview`
  could have its body replaced by the post's body until a refresh. The channel is now scoped per
  document: the edit view links the preview as `?preview=<collection>:<id>` and editors only
  broadcast on that document's channel. A bare `?preview` / `?preview=true` still shows drafts but
  no longer receives live updates — reopen preview tabs from the edit view after upgrading.

## [0.27.0] - 2026-09-13

### Changed

- **Images on Cloudflare work with no setup.** Public renditions (`<CmsImage>`, `cmsImageUrl`,
  `cmsSrcset`) used to emit `/cdn-cgi/image` URLs on the Cloudflare target, which only resolve on
  a custom domain with Image Transformations enabled for the zone — so every new project saw
  broken images in `astro dev`, on `*.workers.dev` and on its first custom-domain deploy. They
  now use `/api/cms/img` on every platform, and on Workers that route resizes through the
  Cloudflare Images binding (`env.IMAGES`, declared by `@astrojs/cloudflare` on every build)
  and stores renditions in the edge cache. Same Images pricing, no dashboard toggle.
- **Admin thumbnails on Cloudflare are real thumbnails.** The same route used to stream the
  full-size original on Workers (no sharp), so the Media Library and image pickers loaded
  multi-hundred-KB files per tile.

### Added

- `images: { cloudflare: "cdn-cgi" }` restores the previous behaviour for sites that have
  enabled zone Image Transformations and want renditions served by the edge without invoking
  the Worker. `astro dev` keeps using the Worker route regardless.

## [0.26.1] - 2026-09-13

### Fixed

- **Content editor no longer spins the CPU on a new page.** The selection toolbar's `BubbleMenu`
  received fresh `options`/`shouldShow` props on every render, and Tiptap 3.22 dispatches an
  editor transaction whenever those change. That transaction re-rendered the editor, which produced
  new props, which dispatched again — "Maximum update depth exceeded" in the console and a pegged
  core. Both props are now stable references.
- **Live preview of rich text and blocks in production.** `/api/cms/preview/render` was only
  registered in dev because it rendered through Astro's Container API, which doesn't bundle for
  production (Cloudflare Workers in particular). Deployed sites therefore updated plain text fields
  live but left rich text, content and block fields at their last saved state. The endpoint is now
  an Astro page partial — an ordinary on-demand route — so it ships with every build and adapter.

## [0.26.0] - 2026-09-02

### Added

- **Per-document content language.** Collections with translatable fields get a `_sourceLocale`
  column: the language the base row is written in (default `locales.default`). A document exists
  in its source locale plus every locale it has a translation for, and `_availableLocales` now lists
  exactly that (source first). Mixed-language sites can finally store Finnish-only content as
  `_sourceLocale: "fi"` instead of Finnish text under the default locale. The admin edits the
  document on its source-locale tab, offers the translation form on the others (dashed when no
  translation exists yet), and has a "Content language" select in the sidebar. `upsertTranslation`
  refuses the source locale; switching the content language to a locale that already has a
  translation is refused. Migration dry runs validate `_sourceLocale` and reject an overlay for it.
- `find`/`findOne`/`count` accept `availability: "exact"` with `locale` to return only documents
  that exist in that locale (`"fallback"`, the default, keeps today's behaviour). Also exposed on
  the MCP `kide_list_documents` / `kide_count_documents` tools.

### Changed

- **Schema change** — run `pnpm cms:generate && pnpm cms:push` after upgrading. The column is
  additive with a default, so existing rows keep today's behaviour until a document sets it.
- Image nodes in `content`/`richText` fields are editable: `/image` in the slash menu inserts from
  the Media Library; selecting an image reveals alt text, Replace and Remove; dragging shows a
  thumbnail ghost. Bold is disabled inside headings (and stripped when a paragraph becomes one);
  `htmlToRichText` drops bold marks inside headings.
- Relation pickers: selected documents are pinned to the top of the list, a footer says when the
  list is cut at 20, and rows align with the taxonomy picker; a vertical divider separates the
  locale switcher from the action buttons; editor toolbars show the active format more clearly in
  the light theme; off-palette colours render as a "Custom" swatch.

### Fixed

- Clicking into a body field no longer marks the document as changed — the editor now compares
  content semantically instead of by serialised string, so a no-op transaction doesn't trip the
  unsaved-changes guard.

## [0.25.1] - 2026-09-02

### Fixed

- **Taxonomy/menu editors no longer crash on imported items without `children`.** The tree editor
  now normalises its value on load (missing `children` → `[]`, missing `id` → generated), so a
  flat `terms: [{ id, name, slug }]` renders instead of throwing "Cannot read properties of
  undefined (reading 'length')".
- `MODEL.md` describes `taxonomy-terms` and `menu-items` fields with their real value shapes
  (previously reported as `json | any`), and `load({ dryRun: true })` warns about tree items
  missing `id`, `children` or the per-variant keys. The WordPress recipe in `MIGRATING.md` now
  shows `children: []` on every term.

## [0.25.0] - 2026-09-02

### Added

- **Migration dry-run validates translations before any write.** `load()` now checks each item's
  `translations` overlay up front: a collection with no `translatable: true` fields (or a project
  with no `locales`) is an error, the default locale and unsupported locales are errors, and overlay
  keys that `upsertTranslation` would silently drop are warnings. Previously the first
  `upsertTranslation` failure surfaced only after every base document had been created.
- **Nested shapes are validated as warnings.** Inline `content` blocks, standalone `blocks` fields
  and repeater rows are checked against their declared sub-fields; undeclared keys and type
  mismatches land in `report.warnings` (e.g. `body[3]<quote>.quoteText — not a declared field`)
  instead of showing up as raw JSON in the editor. Documents still count as valid — read the warnings.

### Changed

- `MODEL.md` explains the **i18n** column (only `translatable: true` fields accept per-locale
  values) and no longer describes `fields.color()` as having custom/hex entry.
- `MIGRATING.md`: `RECREATE=` needs `--allow-data-loss`; mark translated fields `translatable: true`;
  pick `locales.default` as the site's primary language; repeater rows keep extra keys.
- Editor toolbars: the active formatting state is clearly visible in the light theme (bubble menu
  and rich-text toolbar now use a darker pressed background than hover).

### Fixed

- `fields.color()` shows an off-palette stored value as a "Custom" swatch with its hex and keeps it
  selectable, instead of rendering the empty placeholder while silently holding the value.

## [0.24.0] - 2026-09-02

### Changed

- **Admin chrome CSS is core-owned.** Layout, focus system, editor (Tiptap) styles, shadcn variants
  and the token → utility mapping moved from the project's `src/styles/admin.css` into
  `@kidecms/core` (`admin/admin-base.css`, wired in by the integration), so admin styling fixes now
  ship with the package instead of being frozen at scaffold time. The project's `admin.css` is now
  purely the theme: the `:root` / `.dark` color-token blocks. **Existing projects:** slim your
  `src/styles/admin.css` to just those token blocks (drop `@import "tailwindcss"`, the
  `@custom-variant`, `@theme inline`, and everything below the token blocks) — otherwise the old
  copies of those rules linger and shadow core updates.

## [0.23.1] - 2026-09-01

### Fixed

- `cms:push --allow-data-loss` no longer crashes with "index … already exists" when a table rebuild
  is involved — drizzle-kit emits each unique index statement twice during a recreate, and the
  duplicate is now dropped before executing. (The failed run rolled back cleanly; no data was at risk.)

## [0.23.0] - 2026-09-01

### Changed

- **Package-mode projects upgrade with plain `pnpm add @kidecms/core@latest`.** `cms:upgrade` in a
  package-mode project now prints that guidance instead of running a patch flow; new package-mode
  scaffolds ship without the `cms:upgrade`/`cms:restore` scripts and without `.kide-version`
  (`create-kide-app` ≥0.4.0). `kide eject` now writes the `.kide-version` stamp (baseline = the
  installed version) and adds the upgrade scripts — the patch flow starts existing exactly when the
  runtime becomes vendored. Check the CHANGELOG on upgrade for schema changes and the rare change to
  project-owned files.

## [0.22.0] - 2026-08-31

> **Schema change** — run `pnpm cms:push` (Cloudflare D1: apply migrations): translations-table
> columns are now plain nullable columns.

### Changed

- **`load()` (bulk import) now throws `ImportFailedError` when any document fails to write**, so a
  half-applied import can't end with a success message. The error carries the full report; pass
  `{ throwOnFailed: false }` for the old return-the-report behavior. Dry runs are unchanged.
- Translations tables no longer copy `notNull`/`unique`/`default` from the base field config. A
  translation row is a sparse overlay (readers already skip null), so e.g. a flag-only overlay row
  no longer needs dummy values for required base fields.
- Internal links picked with the document picker now store the document reference (`docId` +
  `collection`) alongside the cached `url` and title. New core helper `resolveLinkUrl(cms, link)`
  resolves the target's current route at render time — links survive slug edits, with the cached
  `url` as fallback for external links, old values, and unpublished/deleted targets. The marketing
  starter's Hero uses it; hand-editing a URL clears the reference.
- `condition` on block sub-fields is honoured: conditional fields show/hide inside the block editor,
  inline content blocks, shared sections and repeater rows, with the same matching rules as the edit
  form. Previously conditions only worked on top-level collection fields.

### Fixed

- `where` on a translatable boolean field with a `locale` no longer throws — the raw-SQL overlay
  branch now binds booleans as 0/1.
- `cms:push --recreate=<slug>` works for slugs that aren't already snake_case (e.g. `front-page`):
  the slug is mapped to its table name the same way the generator does, and identifiers are quoted.

## [0.21.0] - 2026-08-31

> **Schema change** — run `pnpm cms:push` (Cloudflare D1: apply migrations) to create the new indexes.

### Changed

- Admin list columns for `date` fields use the configured admin date format instead of the raw ISO string.
- Every timestamped collection table gets an index on `_updated_at`. Admin lists, the Recent view and
  `sort: { field: "_updatedAt" }` queries no longer full-scan and temp-sort each table per request.
- Recent view: collections with `admin.sidebar: false` are skipped, and only the 50 winning documents are
  loaded (previously 50 full documents per collection were fetched and mostly discarded).
- Relation comboboxes and internal-link pickers search on the server (`/api/cms/admin/search`, now with
  `collection`, `ids` and `limit` parameters and an `href` in results) instead of preloading catalogues:
  the edit page no longer loads 100 documents per relation field and 200 per linkable collection, and
  every document is reachable by typing — not just the newest ones. `loadRelationOptions` /
  `loadMenuLinkOptions` are replaced by `loadRelationMeta` / `loadLinkableCollections`; the
  `LinkOptionGroup` type is now `LinkableCollection` (`{ collection, label }`).
- All relation pickers share one searching combobox (`DocumentCombobox`): relation sub-fields inside
  blocks, inline content blocks, shared sections and repeater rows now use it too (previously a select
  fed from a preloaded list). Search results are ordered by last update, labels for a document's
  existing selections are resolved server-side when the edit form renders, and read-only relation
  fields display document titles instead of an empty select.

## [0.20.0] - 2026-08-20

> **Schema change** — run `pnpm cms:push` (Cloudflare D1: apply migrations) after
> upgrading. The diff is additive (one nullable column plus indexes) and touches no
> existing rows, but comment queries select `edited_at`, so an unpushed database
> will error on them.

### Added

- **Needs you** — a queue of the documents actually waiting on you: your own open
  assignments, plus everything submitted for review if you are an approver. It sits
  above Recent with a count badge, and only appears when collaboration is switched
  on for a collection you can read. `collaboration.assignedTo()` existed and was
  read by nothing; this makes review states into a workflow instead of per-document
  decoration.
- Comments can be edited by their author, with an `(edited)` marker. Deliberately
  author-only — unlike delete, rewriting words that appear under someone else's name
  is not something an approver should be able to do.
- Comment delete is reachable at last. `deleteComment` was implemented and
  authorized end to end but no UI ever called it. Resolve, Edit and Delete now live
  in a per-comment menu.
- Indexes on `cms_locks(collection, document_id)`, on `(_status, _publish_at)` and
  `(_status, _unpublish_at)` for drafts-enabled collections, and on
  `cms_collaboration(editor)` / `(review_state)`. Every one backs a query the CMS
  runs on its own — lock acquisition on each edit-page open, the publish sweep on
  each cron tick, the nav badge on each admin render — and each was a full scan.

### Changed

- **A failed save now points at the field that caused it.** The error carries the
  field name, so the admin expands the field's group if collapsed, scrolls to it,
  focuses it, and marks it invalid until you start typing. Previously a transient
  toast was the only clue, and the field could be inside a collapsed panel.
- Validation messages read as labels: "Title is required." rather than
  `Field "title" is required.`
- Native browser validation bubbles are suppressed in favour of the admin's own
  reporting. The browser's constraint engine still runs (`required`, `maxlength`,
  `type=email`); only its presentation is replaced, so the same missing field looks
  identical whether the browser or the server caught it.
- First-run setup is gated on an **admin** existing rather than any user at all.
  An invite that created an editor before the first admin would otherwise leave a
  project permanently redirected to a login it had no account for.
- Assignee menu: one row per person. "Assign to me" is a distinct action above a
  separator rather than a duplicate of your own roster entry, and the empty state
  reads "No assignee" with a placeholder avatar instead of "none".
- Comment composer grows with its content instead of scrolling a one-line field;
  Shift+Enter inserts a newline.
- Collaboration rows and comments are removed when their document is deleted. They
  outlived it before, and an orphaned review row still counted toward the badge.

### Fixed

- `indexed` is no longer documented as a field option in `CLAUDE.md` or the public
  field reference — it was never implemented in `BaseFieldConfig` or the generator.
- Removed a stray `admin/components/Untitled` file that was accidentally committed
  and shipped inside the npm package in 0.19.0 and 0.19.1.

## [0.19.1] - 2026-08-20

### Changed

- Assets: the filter/upload row is now sticky, and selecting assets swaps the
  Upload button for the selection count and its Delete/Cancel actions instead of
  inserting a separate toolbar above the grid. The row is a permanent element
  whose contents change, so selecting no longer shifts the grid down, and the
  actions stay reachable while scrolling. The row carries a bottom border and a
  hairline background bleed so thumbnails scrolling underneath do not show
  through at its edges.

## [0.19.0] - 2026-08-20

### Added

- Asset delete-safety. `assets.delete()` now refuses to delete an upload that is
  still referenced and throws `AssetInUseError` (carrying the list of documents)
  unless called with `{ force: true }`; `DELETE /api/cms/assets/:id` answers
  **409** with the same payload, and `?force=1` proceeds. The check lives in core
  because the endpoint is reachable directly, not only through the admin.
- `findAssetUsage()` / `countAssetUsage()` — where an upload is used. Candidate
  columns are derived from the collection config (`image` fields match exactly,
  JSON-serialized fields by substring), and the scan covers translations tables
  and the `_published` snapshot, so an image that survives only in published
  content still counts as used.
- `GET /api/cms/asset-usage` — `?id=` for the detail list, `?ids=` for batch
  counts. Deliberately outside `/api/cms/assets/…`, where a static segment is
  shadowed by the `[id]` route whenever it is not registered.
- Admin: the asset edit page gained a "Used in" card listing the documents that
  reference it; the assets grid warns before bulk-deleting anything still in use.
- Indexes on `cms_assets.storage_path`, `.hash`, and `.folder` — `findByUrl` runs
  on every image render and had none.

### Changed

- **Breaking:** `cmsImage()` is now `cmsImageUrl()`, and `<CmsPicture>` is now
  `<CmsImage>` (`src/components/CmsImage.astro`). Renaming both makes the split
  legible: `<CmsImage>` is how you render an image, `cmsImageUrl()` is for when
  you need a URL string instead of an element (og:image, CSS `background-image`,
  JSON-LD, email). Update imports — `cmsSrcset` is unchanged.
- A deleted or missing upload no longer renders a broken image. `<CmsImage>`
  renders nothing when the asset is gone, and `stripMissingAssetImages()` drops
  dead inline images from rich-text and content fields before rendering.
- **Breaking:** `findAssetUsage()` returns `{ refs, incomplete }` and
  `countAssetUsage()` returns `{ counts, incomplete }`. `incomplete` names
  collections that could not be searched, so a caller can never read a partial
  scan as "unused" — `assets.delete()` now refuses in that case too, and the
  delete dialogs say so rather than staying silent.
- Delete dialogs report the outcome of the reference check in every case — used,
  not used, or could not be checked. Previously a failed lookup was swallowed and
  looked identical to "nothing references this".

### Fixed

- `cms:push` no longer refuses additive schema changes. drizzle-kit's
  `hasDataLoss` covers the whole diff including the runtime FTS search tables,
  which `push.ts` already filters out of what it executes — so any additive
  change made while a search index existed was blocked with a "this diff loses
  data" message listing only harmless statements.
- `dev:preview` clears Vite's prebundle cache when `pnpm install` relinks
  `node_modules` without changing the lockfile. The stale cache broke hydration
  across every admin island and survived server restarts, since Vite keys the
  cache on the lockfile.
- `dev:preview` restarts the preview server when the integration changes or a new
  route file appears. Injected routes are registered once at
  `astro:config:setup`, so a synced-in route was silently absent until a manual
  restart, and requests fell through to whatever else matched.

## [0.18.1] - 2026-08-20

### Added

- Marketing starter: the posts `body` content field now offers the `cta` and
  `form` blocks inline, same as pages.

### Changed

- Marketing starter: the Submissions list no longer shows a "New Submission"
  button — submissions only ever come from the public form endpoint, so the
  collection now declares `access: { create: () => false }`.

### Fixed

- Admin thumbnails respect the asset's focal point everywhere: the media
  library browse dialog and the image field preview now steer their
  `object-cover` crop with `object-position`, matching the assets grid.
- Bulk asset uploads report completion with the standard floating toast instead
  of inline text above the grid.
- Menus editor: the internal-link picker regained its compact size and correct
  row proportions (a link-field restyle had squeezed it, which also narrowed
  the results dropdown). The picker now accepts caller styling overrides.
- Marketing starter: the form block aligns with the content column instead of
  centering itself mid-page.

## [0.18.0] - 2026-08-19

### Added

- Form submissions now behave like an inbox: opening a `new` submission
  automatically marks it `read` (system-side, like email), and the submission
  view's dead Save button was replaced with an Archive / Unarchive action. The
  `status` field was previously unreachable — nothing could ever leave "new".
- Marketing starter: a `form` block. Editors can place any admin-built form on
  the front page or inline in page content via a relation picker; rendering
  delegates to the existing `CmsForm` component.
- Link fields: the picked document's title is stored alongside the URL, and an
  empty Label now falls back to it at render time. Picking a document no longer
  overwrites a label you typed.

### Changed

- Marketing starter: the hero block uses a structured link field (internal
  document picker) for its CTA instead of hand-typed label/href text fields,
  and renders as a full-width light grey band. The CTA block is a rounded card
  and the full-bleed divider lines between blocks are gone.

### Fixed

- Link field layout: Link and Label sit on one row with fixed column widths — a
  long picked document title truncates instead of inflating the picker (grid
  `minmax(0, …fr)` tracks plus a `min-w-0` on the picker row). The picker
  trigger also matches standard field height and background now, and the
  redundant `(internal)`/`(external)` hint is gone.

## [0.17.1] - 2026-08-19

### Changed

- Marketing starter: regular pages now use a `content` field — prose-first
  editing with an inline `cta` block — instead of the `blocks` builder; the
  front page keeps the full block builder. The CTA block was restyled from a
  full-bleed band into a simple rounded card inside the content column.

### Fixed

- Live preview now works when the preview tab is opened **after** edits were
  made. The preview page announces itself on the `cms-preview` channel and the
  admin form replays every field's current (unsaved) value — simple fields,
  rich text, content, and blocks. Previously only the open-preview-first order
  streamed changes.
- A content document ending with a block no longer stores the editor's trailing
  cursor paragraph, which rendered as visible empty space under the block on
  the public site. The renderer also trims trailing empty paragraphs from
  already-saved documents.
- Inline block cards in the content editor now match the standalone blocks
  editor styling — card background, header treatment, bordered type badge, and
  the whole header row toggling expand/collapse — instead of a washed-out
  variant with a selection ring.
- Command menus (search palette, select fields): the keyboard-focused item now
  has a visible background. `--accent` was identical to the near-white
  `--muted`, making focus practically invisible in light mode.
- `kide mcp`: a `no such table: cms_*` error now explains that the database
  schema is out of sync with the CMS config and points to `pnpm cms:push`.

## [0.17.0] - 2026-08-18

### Added

- The dev server now watches the `collections/` directory, not just
  `cms.config.ts`: adding, editing, or deleting a collection file regenerates
  `.generated/` and pushes the schema automatically. Previously a field edit
  inside an existing collection file showed up in the admin form (Vite module
  reload) while the database column and validators lagged behind until
  `cms.config.ts` itself changed.

### Fixed

- `kide mcp` picks up schema changes without a client reconnect. The stdio
  server read `cms.config.ts` and the generated API once at startup, so a
  collection added mid-session stayed invisible to MCP tools ("Unknown
  collection") until the client reconnected. The project modules now load in a
  child process that is respawned on the next tool call after `cms.config.ts`,
  `collections/`, or `.generated/api.ts` change on disk. A broken config no
  longer prevents the server from starting either — tool calls report the load
  error until it's fixed.

## [0.16.3] - 2026-08-17

### Fixed

- Identical field classes could render visibly different background colors
  (single-digit hex differences, e.g. the content editor vs. plain inputs in
  dark mode): translucent fills composite differently across browser paint
  layers (a `backdrop-filter` child promotes its container to its own layer).
  Field surfaces now use precomputed **opaque** tokens — `--field` and
  `--field-subtle` in `src/styles/admin.css` — so every field, empty state,
  table, and picker renders the exact same pixel value by construction.

### Changed

- Extended color palette cleaned up: six dead tokens removed
  (`foreground-secondary`, `foreground-tertiary`, `hover`, `input-border`,
  `destructive-subtle`, `accent-subtle`) and the survivors renamed to the same
  bare-name convention as the shadcn tokens (`--surface`, `--muted-strong`,
  `--placeholder`, `--field`, `--field-subtle`), with `--color-*` names living
  only in the `@theme inline` mapping. If your custom fields referenced the
  removed tokens, define them in your own `admin.css`.

## [0.16.2] - 2026-08-17

### Removed

- `database.dialect`/`database.url` config and the field-level `indexed` option:
  both were accepted but never consumed anywhere — `"postgres"` in particular
  implied support that never existed. The database engine is entirely determined
  by the project's `adapters/db.ts`, not a declared dialect. Existing configs
  with `database: { dialect: "sqlite" }` or `indexed: true` on a field just drop
  the line — neither ever had any effect.

### Changed

- Dark-mode input/textarea/select/checkbox fills had much higher contrast against
  the page background than their light-mode equivalents (roughly 10x, from a
  token that's also shared with the border color). Toned down to ~3.5x — still
  visible, no longer the odd one out between themes.
- Dark-mode outline/input-styled buttons share that same fill token, but a
  button needs to read as clickable, not recede like a field — bumped their
  fill back up (independent from the form-control value) so they don't blend
  into the page in dark mode.

## [0.16.1] - 2026-08-17

### Fixed

- Files uploaded after `astro build` 404d in production on the Node target: static
  serving only knows files present at build time. `/uploads/*` is now served
  through the storage adapter on every platform (previously a Cloudflare-only
  route). The storage contract gains an optional `getFileStream` — wired in the
  template's `runtime.ts` (package-mode upgrades see this one-line addition in
  careful-review); custom adapters without it are served buffered via `getFile`.
- Booting a production build against a database with no schema (e.g.
  `pnpm build && pnpm preview` before any `pnpm cms:push`) redirected to
  `/admin/setup`, which then crashed against the missing tables. The middleware
  now returns a clear 503 telling you to run `pnpm cms:push`.

## [0.16.0] - 2026-08-17

### Added

- Edit bar: logged-in editors browsing the public site get a floating "Edit this
  page" chip linking straight to the document's edit view. Pages opt in by
  rendering `data-cms-doc="<collection>:<id>"` (the marketing starter wires its
  front page, pages, and posts). Anonymous visitors pay nothing: the injected
  client only acts on a non-sensitive hint cookie set during admin visits, then
  verifies the real session against a new `/api/cms/edit-bar` endpoint. The chip
  is client-injected, so cached public HTML stays identical for everyone.
  Disable with `admin.editBar: false`.

### Changed

- The URL column now links published documents to their live page and only uses
  `?preview=true` for never-published drafts (which have no live page). Checking
  "is my change live?" from a list view now shows the real site, not draft state.
- The assets bulk-selection toolbar stays pinned to the top of the viewport while
  scrolling a long grid.
- Destructive buttons (Delete, Discard changes) got a visible border matching
  their fill and higher-contrast text, aligning them with the other button
  variants in both themes.

## [0.15.0] - 2026-08-17

### Added

- Drag-and-drop upload on the assets page: drop files from your file manager anywhere
  on the page to upload them into the open folder. Uses the same pipeline as the
  Upload button (progress, single-upload redirect, bulk notice), and never triggers
  from the existing drag-to-folder sorting of asset cards.
- List views show a URL column for collections with a public route (`preview` or
  `pathPrefix`): the document's live path as a link that opens in preview mode, with
  `/` shown as "Homepage". Part of the default columns; when overriding
  `views.list.columns`, opt in with `"__page"`. The Singles view has the same column.
- Default list columns now include Created At (skipped for `timestamps: false`
  collections).
- `pnpm dev:preview` — a repo-local sandbox that assembles a starter into a sibling
  project, seeds it, and live-syncs source edits into it. For working on the admin
  against realistic content; excluded from scaffolded projects.

### Changed

- Admin responsive behavior reworked: the nav sidebar collapses into the mobile
  drawer below 1400px (was 1024px), the edit view keeps its two-column field layout
  down to 1024px (was 1536px), and the edit-view header stacks title and actions on
  narrow screens instead of truncating the title.
- The admin's `2xl` breakpoint is now 100rem/1600px (was 96rem/1536px), so the
  roomier wide-screen spacing no longer triggers at ~110% browser zoom on a laptop.
  Kept in rem deliberately: mixing units across breakpoints breaks Tailwind v4's
  variant ordering, leaving the overridden tier silently losing the cascade.
- Edit-view body padding is symmetric left/right (the left edge was wider at 2xl).
- Single-file uploads land on the new asset's detail page again; bulk uploads show
  upload progress and a completion notice instead of silently refreshing the list.
- Asset-grid thumbnails crop around the asset's focal point when one is set.
- Menu/taxonomy item editor inputs share one height and a lighter background
  (label, link-type select, URL input, and document picker no longer mismatched).
- Singles view columns renamed and reordered to match list views (URL instead of
  API slug, "Updated At").

### Fixed

- Hover-revealed controls (image-field remove button, asset-card selection checkbox
  and drag handle) were invisible when focused via keyboard — now revealed on focus.
- Recent and Singles views always showed a Locales column, even in single-locale
  projects; now gated the same way as collection list views.
- In dev, uploading a single asset redirected to its detail page before Vite had
  picked up the file, rendering a broken image until manual refresh. The settle
  delay now covers the XHR flow (and production skips it entirely).

## [0.14.3] - 2026-08-15

### Fixed

- `@kidecms/core` on npm had no README, no keywords, and its homepage link pointed at
  the monorepo's README anchor. Added a package-scoped `README.md` and `LICENSE`
  (`verify-pack.mjs` already allowed both at the package root; they were never
  created), keywords for npm search, and `homepage`/`bugs` fields.

## [0.14.2] - 2026-08-15

### Fixed

- Draft (`?preview`) responses could be cached by Astro's route caching and served to
  anonymous visitors, or a stale cached redirect could make the editor's own preview
  tab appear broken for up to 24h. The auth middleware now disables caching on every
  `?preview` request after the page renders, regardless of what the page itself does.
- `/blog/**` in `astro.config.mjs` used glob syntax, which Astro 7 route rules don't
  support — blog caching silently never activated. Fixed to `/blog/[...slug]`.
- The generic `findOne({ where: {...} } )` mistake (the flat-filter shape `find` uses,
  not `findOne`) existed in two runtime call sites — the forms submit endpoint and the
  admin's shared-block form lookup — both silently returning the first row instead of
  the requested one once more than one row exists. Fixed both call sites.
- Login page now shows a message for the rate-limited error case (previously silent)
  and a generic fallback for any other error code.

### Changed

- Blank template landing page (`src/pages/index.astro`) restyled: removed the stray
  Astro logo (leftover from the base template, not a Kide mark), and reworked as a
  centered light layout in the spirit of Payload's welcome screen.
- **Marketing starter**: reworked front page as a proper `front-page` singleton
  (was a `pages` doc with a magic `home` slug); moved sidebar placement for
  `form-submissions` under Library (was showing under Content); gave `features`/`faq`
  repeater fields explicit `itemFields` instead of relying on a legacy auto-detect
  fallback; visual restyle (grayscale, no eyebrow field, section dividers); added
  `afterUnpublish` cache invalidation to all content collections; `submitRedirect`
  now sanitized with `safeUrl`; submission `data` field is now truly read-only.

## [0.14.1] - 2026-08-14

### Fixed

- Cloudflare deploys crashed on setup/login: production Workers rejects PBKDF2
  above 100k iterations (local `wrangler dev` doesn't enforce the cap). Hashing
  now uses 100k on Workers and 600k elsewhere; the per-hash iteration count
  keeps existing hashes verifying on both runtimes.

## [0.14.0] - 2026-08-14

### Added

- **Starter templates.** `starters/<name>/` overlay directories ship with the template;
  `create-kide-app` lists them from the cloned tag (Blank stays the default). First
  starter: **Marketing site** (pages with blocks, blog + taxonomy, menu, contact form,
  seed content). Verified per release by `pnpm verify:starters`.
- Seed content is project-owned: `kide seed` reads `src/cms/seed.ts` and no longer
  reads `src/cms/internals/seed.data.ts` — move any contents to `src/cms/seed.ts`
  (upgrades route the legacy file to careful review). New root script `cms:seed`.

### Changed

- Minimum password length lowered from 12 to 8 characters.

## [0.13.0] - 2026-08-14

### Added

- **Dual distribution.** The CMS runtime is now the `@kidecms/core` package, embedded
  in the repo at `src/cms/` and linked via a pnpm workspace. Projects can scaffold in
  **embedded** mode (runtime source in the tree, as before) or **package** mode (thin
  project + npm dependency). Both modes are the same source at the same tag.
- `kide` CLI bin (`kide generate|push|seed|admin|reindex|describe|upgrade|restore|eject|mcp`)
  replaces the project-relative `node --import tsx src/cms/internals/*.ts` script wiring.
- `kide eject` converts a package-mode project to embedded in place (offline,
  version-exact). One-way by design — evaluate on a branch, or use `pnpm patch`
  for small package-mode tweaks.
- `cms:upgrade` is mode-aware: embedded mode applies the managed-runtime patch as
  before; package mode bumps the `@kidecms/core` version and reserves the packet for
  project-owned template files.
- CI: publish-manifest check (`verify:pack`), package-mode end-to-end smoke test
  including eject (`verify:package`), and a release workflow that publishes
  `@kidecms/core` from `v*` tags.

### Changed

- `blocks` is now optional on `fields.content()` — omit it for pure rich text
  (the template's `pages.body` does exactly this).
- **Bare-bones template.** The repo's userland is now the scaffold: one
  `pages` collection (`title`, `slug`, `body`), a minimal public page, no demo
  content, no seeds. The demo collections/pages/blocks, seed data, and the
  scaffolder's "seed demo content?" prompt are gone. Core tests run against a
  committed rich fixture schema (`src/cms/core/__tests__/fixtures/`, regenerate
  with `pnpm test:fixtures`) instead of the userland config, so they pass no
  matter what collections a project defines.

- **Breaking (layout):** the runtime composition root moved from
  `src/cms/internals/runtime.ts` to project-owned `src/cms/runtime.ts`; custom admin
  field components moved from `src/cms/admin/fields/` to project-owned `src/cms/fields/`;
  adapters select platforms via `@kidecms/core/platform/...` specifiers instead of
  relative paths.
- **Breaking (imports):** userland imports the CMS library as `@kidecms/core`
  (previously `@/cms/core`); standalone-script bootstrap is `@kidecms/core/context`.
  Managed runtime code uses relative imports internally.
- The Astro integration resolves all runtime files relative to the package
  (`import.meta.url`) instead of the project root, and sets `ssr.noExternal` +
  React `dedupe` for package-mode installs.
- `src/cms/platform/` is now classified as managed in the upgrade path rules;
  `src/styles/admin.css`, `src/cms/runtime.ts`, and `src/cms/fields/` are
  project-owned ("careful").

## [0.10.0] - 2026-06-10

### Added

- Focal-aware server-side image cropping: `transformImage` accepts width+height and
  crops around the asset's focal point (`?w=&h=&fx=&fy=` on `/api/cms/img`).
- Named image presets (`hero`, `banner`, `card`, `square`, `thumb`, `content`, …) with
  optional overrides via `images.presets` in `cms.config.ts`.
- `<CmsPicture>` component: art-directed `<picture>` with per-breakpoint crops,
  AVIF+WebP sources, automatic focal-point resolution, and CLS-safe dimensions.
- Live per-preset crop previews in the asset detail view.
- Intrinsic width/height captured on upload (raster images).
- Test suite (`pnpm test`): unit tests for auth crypto, slug/HTML/rich-text utilities,
  image URL building and crop math; golden-file tests for the code generator; and
  integration tests running the full `createCms` pipeline against in-memory SQLite.
- This changelog, and scaffold provenance stamping (`.kide-version`) via
  `create-kide-app`.

### Fixed

- Path traversal hardening on the public image transform endpoint.
- Rich-text inline images now render as `<picture>` with AVIF+WebP sources.

## [0.9.1]

Baseline release. Code-first CMS inside Astro 6: collections-as-code with generated
Drizzle schema, TypeScript types, Zod validators, and a typed local API; admin UI
(drafts, publishing, scheduling, versions, locks, i18n, asset library with focal
points, AI assistant); FTS5 search; webhooks; audit log; Node.js and Cloudflare
(D1/R2) deploy targets.

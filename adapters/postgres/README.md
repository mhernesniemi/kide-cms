# Postgres target config

Config-only scaffolding consumed by [`create-kide-app`](https://github.com/mhernesniemi/create-kide-app) when a Node
project chooses PostgreSQL instead of SQLite. Not used at runtime.

## How it works

The Postgres runtime (`src/cms/platform/node/postgres.ts`, the `postgres` driver) lives in the tree next to the SQLite
profile. When you choose PostgreSQL at the "Which database?" prompt, `create-kide-app`:

- Adds `database: { dialect: "postgres" }` to `src/cms/cms.config.ts`, so the generator emits a Postgres schema.
- Flips the platform selector `src/cms/adapters/db.ts` to re-export `@kidecms/core/platform/node/postgres`.
- Copies `drizzle.config.ts` (PostgreSQL dialect) and `compose.yaml` (a local Postgres for development).
- Writes `CMS_DATABASE_URL=postgres://kide:kide@localhost:5432/kide` to `.env`.
- Patches `package.json` as `package.patch.json` describes: adds `postgres`, removes `better-sqlite3`.

`package.patch.json` is descriptive only; the CLI applies the changes directly.

# @kidecms/core

The runtime behind [Kide CMS](https://github.com/mhernesniemi/kide-cms), the CMS that lives in your Astro app. Define collections in TypeScript, get a generated admin UI and typed content API.

You normally don't install this package directly. Scaffold a project with:

```bash
pnpx create-kide-app
```

`create-kide-app` adds `@kidecms/core` as a dependency and wires everything up. Update it like any other package:

```bash
pnpm add @kidecms/core@latest
```

Need to change the runtime itself? `pnpm exec kide eject` moves its source into your project. This is one-way: from then on you merge updates yourself.

## Links

- [Docs](https://docs.kide.dev/)
- [Live demo](https://demo.kide.dev/admin)
- [Source & issues](https://github.com/mhernesniemi/kide-cms)
- [Changelog](https://github.com/mhernesniemi/kide-cms/blob/main/CHANGELOG.md)

## What's in the box

Admin UI, typed local API, auth, assets, search, webhooks, background tasks, collaboration workflow, and the `kide` CLI (`kide generate|push|migrate|seed|admin|reindex|describe|eject|mcp`). See the [full feature list and quick start](https://github.com/mhernesniemi/kide-cms#readme) in the main repo.

## License

MIT

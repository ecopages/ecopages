---
'@ecopages/core': minor
'ecopages': minor
'@ecopages/react': patch
'@ecopages/file-system': minor
---

`dist/` alone is the deploy. `ecopages build` copies every package the server imports, core and the Integrations included, into `dist/server/node_modules/`, so a copy of `dist/` runs with `node dist/server/app.mjs` or `bun --no-install dist/server/app.mjs`, with no `node_modules`, source or install beside it. Packages with native addons are copied for the platform that built them; `dist/server/manifest.json` records it, and the server and `ecopages start` fail at once on another platform, naming the package. `build.standalone: { include }` copies packages no import names literally, such as one generated into `node_modules` at install, and `build.standalone: false` keeps the server loading packages from the app's `node_modules`. A package copied from a source folder rather than an install, such as a workspace package or a `link:` dependency, leaves its dotfiles and dot-folders behind, so its `.env` or `.git` never reaches `dist/`. Type declarations and source maps of the copied packages stay behind too, and a package brings the peers it declares only when its code loads modules by a computed name, such as with `createRequire`, and does not already import them, so a `typescript` peer kept for types copies no compiler.

A plain `node dist/server/app.mjs` is a production run from its first module: the server entry sets `NODE_ENV` to `production` when the environment leaves it unset, before any module of the app runs, so a package that picks its build as it is imported, such as React, loads its production build. `ecopages start` on Bun runs `bun run --no-install`, so a package missing from `dist/` fails instead of being installed from the registry. The React Integration loads React from the server graph's folder.

`@ecopages/file-system` adds `fileSystem.cloneFile()`, which copies a file as a clone where the file system supports it.

Breaking, acceptable before 1.0: a deploy that copied `node_modules` beside `dist/` still runs, but no longer needs it; remove it, or set `build.standalone: false`. The server loads no `.env` file itself: `ecopages start` still loads them, and a direct run takes them from the runtime, as `node --env-file=.env dist/server/app.mjs`.

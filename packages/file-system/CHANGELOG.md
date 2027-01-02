# Changelog

## 0.19.0

No changes in this release.

## 0.18.1

No changes in this release.

## 0.18.0

### Patch Changes

- [#1628](https://github.com/ecopages/ecopages/pull/1628) [`42ea6ce`](https://github.com/ecopages/ecopages/commit/42ea6cefc215407ac701bb8489b1e5ea70eab4ef) Thanks [@andeeplus](https://github.com/andeeplus)! - `fileSystem.readFile()` and `fileSystem.hash()` throw an error with Node's error as its `cause`, as the other methods that read a file do, so `error.cause.code` tells a missing file from one that cannot be read.

- [#1634](https://github.com/ecopages/ecopages/pull/1634) [`d7dfecd`](https://github.com/ecopages/ecopages/commit/d7dfecd753524c9bbf30c9f7dcb9684e2069dc90) Thanks [@andeeplus](https://github.com/andeeplus)! - `add()` of a file watcher reports a file that is modified after the call and before the watcher has indexed it. In development, an edit to a linked workspace package right after its first page load could be missed. `add(paths, modifiedSince)` takes an earlier time, for a caller that read the files before.

    Neither `add()` nor the `modifiedSince` option reports a file dated in the future, which could restart the dev server again and again.

## 0.17.1

No changes in this release.

## 0.17.0

### Minor Changes

- [#1581](https://github.com/ecopages/ecopages/pull/1581) [`6fe9b5c`](https://github.com/ecopages/ecopages/commit/6fe9b5c0bd348f80a86833e7177dfa7d1703cb1a) Thanks [@andeeplus](https://github.com/andeeplus)! - `fileSystem.moveDirectory(source, destination)` moves a directory to a path that holds nothing. It fails with `EEXIST` when anything is there, an empty directory or a link that leads nowhere included. A custom `FileSystem` passed to `installFileSystem` or `createRecordingFileSystem` needs the new method.

## 0.16.2

No changes in this release.

## 0.16.1

No changes in this release.

## 0.16.0

No changes in this release.

## 0.15.1

### Patch Changes

- [#1510](https://github.com/ecopages/ecopages/pull/1510) [`11dea2e`](https://github.com/ecopages/ecopages/commit/11dea2e32828f8efa582c78133bfb4e096befbc1) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix full page reloads in `ecopages dev` that no edit called for: when a file was only cloned (as a Bun build does on macOS), when a Page sharing the edited module had been prefetched but never opened, and when a syntax error was fixed right after it appeared, which lost the state of the page.

## 0.15.0

No changes in this release.

## 0.14.1

No changes in this release.

## 0.14.0

No changes in this release.

## 0.13.1

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.3

No changes in this release.

## 0.12.2

No changes in this release.

## 0.12.1

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.3

No changes in this release.

## 0.11.2

No changes in this release.

## 0.11.1

No changes in this release.

## 0.11.0

### Minor Changes

- [#1362](https://github.com/ecopages/ecopages/pull/1362) [`a462589`](https://github.com/ecopages/ecopages/commit/a462589c3d860218d98124731c262b1783f087b0) Thanks [@andeeplus](https://github.com/andeeplus)! - `dist/` alone is the deploy. `ecopages build` copies every package the server imports, core and the Integrations included, into `dist/server/node_modules/`, so a copy of `dist/` runs with `node dist/server/app.mjs` or `bun --no-install dist/server/app.mjs`, with no `node_modules`, source or install beside it. Packages with native addons are copied for the platform that built them; `dist/server/manifest.json` records it, and the server and `ecopages start` fail at once on another platform, naming the package. `build.standalone: { include }` copies packages no import names literally, such as one generated into `node_modules` at install, and `build.standalone: false` keeps the server loading packages from the app's `node_modules`. A package copied from a source folder rather than an install, such as a workspace package or a `link:` dependency, leaves its dotfiles and dot-folders behind, so its `.env` or `.git` never reaches `dist/`. Type declarations and source maps of the copied packages stay behind too, and a package brings the peers it declares only when its code loads modules by a computed name, such as with `createRequire`, and does not already import them, so a `typescript` peer kept for types copies no compiler.

    A plain `node dist/server/app.mjs` is a production run from its first module: the server entry sets `NODE_ENV` to `production` when the environment leaves it unset, before any module of the app runs, so a package that picks its build as it is imported, such as React, loads its production build. `ecopages start` on Bun runs `bun run --no-install`, so a package missing from `dist/` fails instead of being installed from the registry. The React Integration loads React from the server graph's folder.

    `@ecopages/file-system` adds `fileSystem.cloneFile()`, which copies a file as a clone where the file system supports it.

    Breaking, acceptable before 1.0: a deploy that copied `node_modules` beside `dist/` still runs, but no longer needs it; remove it, or set `build.standalone: false`. The server loads no `.env` file itself: `ecopages start` still loads them, and a direct run takes them from the runtime, as `node --env-file=.env dist/server/app.mjs`.

### Patch Changes

- [#1326](https://github.com/ecopages/ecopages/pull/1326) [`e154ed2`](https://github.com/ecopages/ecopages/commit/e154ed2bc543c630c1e477ceb7ffc7942f391bfc) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `fileSystem.linkDirectory(target, linkPath)`, which links a directory to another: a junction on Windows, which needs no privilege, and a symbolic link elsewhere. It fails when `linkPath` exists. A custom `FileSystem` passed to `installFileSystem` must now implement it.

- [#1353](https://github.com/ecopages/ecopages/pull/1353) [`80d9e0a`](https://github.com/ecopages/ecopages/commit/80d9e0a347945c1a44cc9a2e88bd2ba062886897) Thanks [@andeeplus](https://github.com/andeeplus)! - `fileSystem.glob` takes `followSymlinks`: it enters linked folders and names each file by its path through the link, and fails on a link back to a folder it is already inside, naming the link. Given a function instead of `true`, it also calls it with each link it follows and the link's real path, an empty folder included. Without it, a glob still does not enter a linked folder, as Node's `fs.glob` does not.

- [#1332](https://github.com/ecopages/ecopages/pull/1332) [`777e67c`](https://github.com/ecopages/ecopages/commit/777e67cc8b13efa1541f65649fd7c5105e4ee815) Thanks [@andeeplus](https://github.com/andeeplus)! - `fileSystem.watch` takes `modifiedSince`: each existing file the watch's initial index finds modified at or after that time is reported as a `change` before `ready` resolves, so an edit made before the watch read the file is not lost. Paths a later `add()` indexes are not reported.

- [#1304](https://github.com/ecopages/ecopages/pull/1304) [`59c038d`](https://github.com/ecopages/ecopages/commit/59c038dbc462210f062ed50da96692957a9df344) Thanks [@andeeplus](https://github.com/andeeplus)! - On macOS, the file watcher now reports edits that the system dropped. While other processes write many files, `fseventsd` drops native events and Node and Bun do not say so, so an edit during a large install or checkout, or one made right after `ready` before the native stream runs, was never picked up. The watcher now rescans its roots about every two seconds, less often on large trees, and reports what differs from what it saw, without repeating changes the native watcher delivered. A rescan calls `ignored` about once for every entry, so keep that predicate cheap. A rescan runs only on macOS; Linux and Windows report an overflow themselves and are unchanged.

## 0.10.3

No changes in this release.

## 0.10.2

No changes in this release.

## 0.10.1

No changes in this release.

## 0.10.0

No changes in this release.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.1

No changes in this release.

## 0.7.0

### Minor Changes

- [#1137](https://github.com/ecopages/ecopages/pull/1137) [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c) Thanks [@andeeplus](https://github.com/andeeplus)! - Require Node.js `^24.22.0 || >=26.0.0`, declared in `engines.node`. Node 24 releases before 24.22 and Node 25 are no longer supported, because older Node 24 releases report file deletions unreliably in the Linux recursive watcher. Upgrade Node.js before updating.

- [#1071](https://github.com/ecopages/ecopages/pull/1071) [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/file-system/path`, path operations that always return forward slashes, with converters from native paths and `file:` URLs. `fileSystem.realpath`, `glob`, `readdir`, `readlink`, `mkdtemp` and watcher events now return paths in that form on Windows.

    Ecopages now holds every path in that form, so on Windows paths no longer leak backslashes into URLs, cache keys and generated imports, and a separator difference no longer breaks a path comparison. On Windows, resolved config paths (`rootDir` and `absolutePaths.*`) and the paths build plugins receive in `onResolve`, `onLoad` and `transform` are now forward-slash paths such as `D:/app/src/page.tsx`. A server build with `preserveModules` also names a module on another drive than its root instead of failing.

- [#1100](https://github.com/ecopages/ecopages/pull/1100) [`eea38b2`](https://github.com/ecopages/ecopages/commit/eea38b2b330dd937d96e16cb4078d8da3b64dc26) Thanks [@andeeplus](https://github.com/andeeplus)! - Core now owns the development lifecycle of stylesheets, and a stylesheet Processor only transforms them.

    Breaking: `Processor.transformStylesheet(css, file)` returns `{ css, dependencies }` instead of a string. `dependencies` lists the absolute paths of the other files the transform read, such as the partials an `@import` inlined, and core keeps the stylesheets among them; take them from the transform (PostCSS `dependency` messages, Lightning CSS `dependencies`). To migrate a custom Processor, return `{ css }` where it returned the CSS string, and add `dependencies` when it inlines other files.

    - An edit to an `@import` partial rebuilds the stylesheets that inline it, whatever the form of the import (`layer()`, a media query, an unquoted `url()` or an alias). Their links refresh, modules that import them as text hot-update with the new CSS, and server modules that embed them, as for Lit SSR, are rebuilt.
    - A stylesheet Processor may implement `invalidateStylesheets(files)` to name the stylesheets a change to other files makes stale, or `'all'`. The PostCSS Processor uses it to recreate its plugins and rebuild `dependencyEntryPaths` (every entry when unset) after an edit to any file that is not a stylesheet, so Tailwind still finds new classes.
    - `writeSourceRelativeStylesheet` and `SourceRelativeStylesheetDirs` are no longer exported from `@ecopages/core/processor`, since core writes processed stylesheets itself.
    - `@ecopages/core/processor/contract` exports `stylesheetProcessorContract`, the cases a stylesheet Processor must pass.
    - `@ecopages/postcss-processor` no longer prewarms, caches, writes or broadcasts stylesheets itself and has no default `watch`. `PostCssProcessor.processPath`, `PostCssProcessor.processStringOrBufferSync`, `getFileAsBuffer` and the `ProcessPath` and `ProcessStringOrBufferSync` types are removed; use `PostCssProcessor.processStringOrBuffer`, or `transformWithPostcss` for the CSS with its dependencies. The package `main` and `types` now point at `src/index.ts`.
    - `@ecopages/file-system` adds `fileSystem.tempDir()`, the operating system's directory for temporary files.

- [#1059](https://github.com/ecopages/ecopages/pull/1059) [`507dca2`](https://github.com/ecopages/ecopages/commit/507dca219ea88f97bb864b0bf4c50db2c9b0456a) Thanks [@andeeplus](https://github.com/andeeplus)! - Keep serving the last good vendor output when a dev vendor-graph build fails as a whole, keep every entry in `dev-vendor-entries.json`, rebuild vendors after a package install without a restart, and build the new bare imports of one module in a single vendor build.

    `FileStats`, returned by `stat()` and `lstat()`, gains a required `mtimeMs` field; a custom `FileSystem` implementation must now return it.

## 0.6.1

No changes in this release.

## 0.6.0

### Minor Changes

- [#922](https://github.com/ecopages/ecopages/pull/922) [`6c6a6bf`](https://github.com/ecopages/ecopages/commit/6c6a6bf1f58aa14d43f370b27f03a3be8b20f8f8) Thanks [@andeeplus](https://github.com/andeeplus)! - Production `ecopages start` loads its routes and server modules from `dist/` and `node_modules/`. The build writes the filesystem route list into `dist/server/routes.json`; start loads that list and does not scan source Pages or compare source fingerprints. Start does not copy the source public directory into `dist/`; the build already did. The deploy manifest no longer records the source config path or hash. Start, through `ecopages start` or `node dist/server/app.mjs`, checks that `dist/` is complete (one build id, every listed output exists, the route list present). Production server output leaves `import.meta` pointing at the emitted files.

    This is a breaking change: a deploy that relied on source Pages at startup, source config identity checks, or production `import.meta` pointing at source files will fail. Declare files a production module reads next to itself in `serverFiles`, or move them to `public/`.

- [#928](https://github.com/ecopages/ecopages/pull/928) [`ea0d42d`](https://github.com/ecopages/ecopages/commit/ea0d42d4eb0368bfd2d93e5bb5e8a706d32eaa95) Thanks [@andeeplus](https://github.com/andeeplus)! - Use native recursive filesystem watchers, support adding paths to a running watch, report directory changes, and handle missing watch roots. When a native event omits its filename, reconcile the root and may emit rescan events for mapped requested roots; the Project Watcher coalesces them into a runtime restart request. Native events are coalesced for 50 ms, so a change may be reported while a file is still being written. If registration through `add()` fails, the new paths are rolled back so the same paths can be retried. Permission-denied children are skipped during indexing so accessible siblings remain watched. Remove Chokidar from file-system and core.

### Patch Changes

- [#931](https://github.com/ecopages/ecopages/pull/931) [`6b8b8ac`](https://github.com/ecopages/ecopages/commit/6b8b8acf46f0853930aeb25370bce38674ef623e) Thanks [@andeeplus](https://github.com/andeeplus)! - `watch()` no longer descends into subtrees its `ignored` predicate ignores without stats, so on Linux a recursive root does not open kernel watches for `node_modules` and similar folders. A directory removed while it is being indexed is treated as gone instead of reported as a watcher error, a directory found after `close()` opens no new native watcher, and a folder allowed by a later `add()` reports its changes. The development watcher also reports a build input recorded after startup when it lies under an additional watch path base, and production start rejects an unreadable browser client manifest instead of starting without it.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.2

### Patch Changes

- [#823](https://github.com/ecopages/ecopages/pull/823) [`4026351`](https://github.com/ecopages/ecopages/commit/40263519401705b54e90efc8ce93c2bf70cdb9e5) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `stat`, `lstat`, `readdir`, `readlink`, `mkdtemp` and `rename`. `stat`, `lstat` and `readdir` report whether a path is a file, a directory or a symbolic link (and its size for stats); `readdir` can list subdirectories too. A missing path throws an error whose `code` is `ENOENT`. When `write` or `writeAsync` fails, the thrown error keeps the original error as its `cause`, so its `code` stays reachable.

## 0.3.1

### Patch Changes

- [#788](https://github.com/ecopages/ecopages/pull/788) [`d7a5bee`](https://github.com/ecopages/ecopages/commit/d7a5bee78fc670398b50b5da215c5d91cdccddbd) Thanks [@andeeplus](https://github.com/andeeplus)! - A build error from one file in a multi-file save now stays visible instead of being cleared by the hot update of another file in the same save. A hot update that cannot be applied, for example because a module throws when it is evaluated, now reloads the page instead of leaving a stale page. The file system toolkit gains `realpath`, and the workspace package watcher uses it instead of `node:fs`.

## 0.3.0

### Minor Changes

- [#579](https://github.com/ecopages/ecopages/pull/579) [`8160662`](https://github.com/ecopages/ecopages/commit/816066208a9ff738661a5591689001526965d3e6) Thanks [@andeeplus](https://github.com/andeeplus)! - `fileSystem.watch(paths, { onChange, onError, ignored })` watches files and directories recursively and reports each added, changed or removed file. An ignored directory is never read.

- [#574](https://github.com/ecopages/ecopages/pull/574) [`8abf88a`](https://github.com/ecopages/ecopages/commit/8abf88a25e3b8ca1a24f36864cc9ac7b1f980f33) Thanks [@andeeplus](https://github.com/andeeplus)! - File system calls and content hashes use the Node implementation on every runtime. A path now has one component id on Node and on Bun.

    **Breaking:**

    - `BunFileSystem`, `bunFs`, and the `@ecopages/file-system/bun` export are removed. `fileSystem` is `NodeFileSystem`.
    - `rapidhash` no longer calls `Bun.hash`. It uses the SHA-256 prefix on every runtime, so ids generated on Bun change.

- [#573](https://github.com/ecopages/ecopages/pull/573) [`451db72`](https://github.com/ecopages/ecopages/commit/451db7229ea4347dda001d102e85a7fbf410bd53) Thanks [@andeeplus](https://github.com/andeeplus)! - `createApp()` always uses the Node HTTP host. A Bun process still logs `Bun server running at`, because that line names the runtime that launched the process.

    On Bun, `ssr: true` scripts in `dependencies.scripts` now load through the same server build as on Node, so their CSS, MDX and image imports resolve as they do on Node. A Lit SSR script the asset pipeline cannot build is reported as a failed SSR preload instead of being imported from source.

    Ecopages packages no longer add Bun's global types to a TypeScript compilation, and the `ecopages` CLI no longer lists `bun-types` as a peer dependency.

    **Breaking:**

    - `createApp({ adapter })` is removed. There is no Bun adapter and no `adapter: 'auto'`.
    - `createApp()` no longer takes a WebSocket data type argument.
    - On Bun, `serverOptions` no longer reach `Bun.serve`. Only `port` and `hostname` are read, so Bun-only keys such as `tls` and `idleTimeout` are ignored.
    - An app that uses the `Bun` global or `import.meta.env` and got their types through an Ecopages package must install `@types/bun` itself. `@ecopages/core/env` no longer extends `Bun.Env`; read `ECOPAGES_*` variables from `process.env`, which works on Node and Bun.
    - `CustomElementScriptPreloader` requires `importServerModule`, and its `preferSourceImports` and `resolvePreloadEntrypoint` options are removed. `createCustomElementSsrPreloadEntrypointResolver` is replaced by `createCustomElementSsrPipelineImporter`, which imports the pipeline output itself.
    - `resolveRequestPipelineRuntime` is removed from `@ecopages/core/diagnostics/request-pipeline-metrics`.

## 0.2.0

### Patch Changes

- [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee) Thanks [@andeeplus](https://github.com/andeeplus)! - Node globbing uses `node:fs/promises.glob()`.

All notable changes to `@ecopages/file-system` are documented here.

> Changelog tracking begins at version `0.2.0`. Prerelease history lives in git tags and GitHub Releases.

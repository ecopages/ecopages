---
'@ecopages/core': minor
---

`ecopages start` no longer loads the static site generator, the dev session, the Project Watcher, the HMR manager, the dev toolbar or the port prompt. The app a server graph creates comes from `@ecopages/core/serve`, and the `ecopages` CLI hands it the build or dev side through an app host; a production start gets none and only serves.

- A taken port at `ecopages start` fails with `Port <port> on <hostname> is already in use`, naming the port, and asks nothing. `ecopages dev` and `ecopages preview` still offer the next free port.
- Running a graph's `app.mjs` with the build or preview mode but without the `ecopages` CLI fails, since only the CLI hands the app the static export.

Breaking changes for code that uses core internals, acceptable before 1.0:

- `createAppFromServerGraph` moves from `@ecopages/core/create-app` to `@ecopages/core/serve`, which also exports `EcopagesApp`. The graph's `createApp` re-exports only `EcopagesApp`.
- `registerPreparedServerGraphApp(dir, appConfig)` takes the app host as a third argument, and `peekPreparedServerGraphApp()` and `takePreparedServerGraphApp()` return `{ appConfig, host }`.
- `IHmrManager` adds `serveDevDocument(request, response)` and `getDevToolbarContribution(input)`.
- `PortManager` no longer creates a Clack prompt of its own: pass `prompt` to ask.

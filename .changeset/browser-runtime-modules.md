---
'@ecopages/browser-router': minor
'@ecopages/core': minor
'@ecopages/dev-toolbar': minor
'@ecopages/react': minor
'@ecopages/react-router': minor
---

The production build runs one app-wide browser build and emits shared `vendor-ecopages-*` chunks for Ecopages packages. Remove per-script `minify`, `treeshaking`, `define` or `excludeAppBuildPlugins` options that differ from the app defaults. The build also fails if it reaches two installed copies of an Ecopages package, or if two Integrations declare one package script from two installed folders, and reports both package roots so you can align their versions.

The production build gives each Ecopages package a dedicated `vendor-ecopages-*` chunk, so its Browser Runtime module state survives a script rerun after navigation. That guarantee is for Ecopages packages: another installed package can share a chunk and keep state there, but only where the bundler happens to place it. A third-party Integration that needs a script to run again after navigation calls `registerRerunScript(id, callback)` instead of relying on module state surviving a rerun.

`IHmrManager.tryHandleAssetRequest` is removed. Development vendor requests go through `tryHandleDevClientRequest`.

After a deploy, the first link an open tab follows into the new build loads the full page. Custom navigation runtimes can compare documents with `isSameBrowserBuild` from `@ecopages/core/client`.

The HMR client and the Dev Toolbar load from `/assets/vendors/` and share core's Browser Runtimes. Update CSP and proxy rules that named either fixed script URL. The Dev Toolbar declares core as a peer dependency, and the dev vendor graph reports conflicting Ecopages package roots as build errors.

`getEcoNavigationRuntime()` from `@ecopages/core/client` now takes no arguments and returns the shared navigation coordinator for the document. Use `registerRerunScript(id, callback)` from the same subpath to register a callback for a matching `data-eco-rerun` script. It returns an unregister function. These APIs replace `window.__ECO_PAGES__.navigation` and `window.__ECO_PAGES__.rerunScripts`.

Use `isHmrConnected()` from `@ecopages/core/client` to check the HMR connection. Integrations and custom navigation runtimes can publish the active Page module for HMR with `setActivePageModule(url)` and clear it with `setActivePageModule(undefined)`.

Call `createRouter()` from `@ecopages/browser-router/client` to get the document's active router. This replaces `window.__ecopages_browser_router__`.

React hydration and React Router share Page state through Browser Runtime modules. `window.__ECO_PAGES__` is removed. Read serialized Page data from `#__ECO_PAGE_DATA__` and wait for React Page hydration with `body[data-eco-hydrated]`. The Dev Toolbar reads Island Host hydration from the DOM.

Custom toolbars subscribe to build errors with `subscribeToBuildErrors(listener)` from `@ecopages/core/client` and call `claim()` to take the messages. The `ecopages:build-error` window events, `BUILD_ERROR_EVENT`, `BUILD_ERROR_CLEAR_EVENT`, `BUILD_ERROR_REQUEST_EVENT` and `BuildErrorDetail` are removed. The Dev Toolbar no longer sets `window.__ECO_DEV_NAV_TELEMETRY__`, so read the JSON in `#__ECO_DEV_NAV_TELEMETRY__`, and it drops the `window.__ECO_DEV_TOOLBAR_APPS__` registry along with the `DevToolbarApp` and `DevToolbarPanelContext` types: use your own `devToolbar.package`.

In `ecopages dev`, a document that holds the files of an earlier vendor graph is refused every file of the new one with `409` until it reloads, so a Browser Runtime that moved into another chunk never loads twice. Dev module, vendor entry and vendor chunk URLs carry a `g` query naming the graph version, and a request is refused for the version it asked for even when it waited across a commit. A document whose HMR client script is requested after a commit is reloaded by the answer to that script. The `?v=` of a dev module URL hashes the module's output and those of its imports, so data a plugin inlined, such as a collection's entries, gives every importer a new URL. A custom `ClientBridgeEvent` `update` import or a script that builds those URLs by hand loads the current graph without it.

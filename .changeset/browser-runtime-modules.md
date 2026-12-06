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

In `ecopages dev`, a request that crosses a rebuild of the vendor graph is refused and never made again: the server does not render or resolve a second time to reach a consistent answer, so a middleware or an Endpoint handler runs once. A document that holds the files of an earlier vendor graph is refused every file of the new one with `409` until it reloads, so a Browser Runtime that moved into another chunk never loads twice, and a document made while the graph moved is an uncached error document that reloads itself. Dev module, vendor entry and vendor chunk URLs carry a `g` query naming the graph version, and a request is refused for the version it asked for even when it waited across a commit. A small classic script the dev server adds to each document (`/assets/__eco_dev__/@recover.js`) reloads a document whose module scripts were refused because the server holds another graph version, or a module version the document can no longer load, and the HMR client and the React Page import ask it for the same reload, at most three times in 30 seconds for all of them and only where `sessionStorage` can count them; update the Content Security Policy only if it blocks same-origin classic scripts. The `?v=` of a dev module URL is the change generation of the module's import closure, so data a plugin inlined, such as a collection's entries, gives every importer a new URL and the modules of an import cycle share one; the server refuses a request for any other `v` of a module with `409`. A custom `ClientBridgeEvent` `update` carries the `moduleUrl` the server issues. A dynamic `import()` whose URL a module builds at run time names the graph version of the module that imports it, so it is refused and recovers like any other URL; an inline script of the document is not stamped.

`EcoReloadRequest`, the argument of `reloadCurrentPage()` on the navigation runtime from `@ecopages/core/client`, no longer has `moduleUrl`, and `@ecopages/react-router` no longer takes a module URL override when it navigates: a navigation always imports the Page at the URL its fetched document names. A custom navigation runtime that read `moduleUrl` should read the document instead.

The `BrowserForeignChildHost` type is removed from `@ecopages/core`: nothing reads a browser host any more.

In `ecopages dev`, a failed build of the HMR client no longer turns HMR off, which sent each script to its own bundle with its own copy of core: the failure is a build error. The dev server still starts, logs the cause, and answers each HTML response with an uncached error document that names it. The next change or install, and the next request once the retry cooldown has passed, builds the client again, so fixing the cause recovers with no restart.

`window.__ECO_HMR_CONNECTED__` is removed, which the Navigation panel of the Dev Toolbar and tests read: call `isHmrConnected()` from `@ecopages/core/client`.

In production, a link into an HTML document with no build identity, such as a response written with `ctx.html(...)` or a file in `public/*.html`, loads as a full page, since the router cannot tell it belongs to the build it holds.

`@ecopages/react` has a new public subpath, `@ecopages/react/page-runtime`, that exports `cleanupPageRoot`, `getPageState` and `setPageState`. It is a contract between Integrations, there so `@ecopages/react-router` reads and writes the Page state React hydration holds through the one module instance of the production `vendor-ecopages-*` chunk; an application does not import it, and it can change in any minor release before 1.0.

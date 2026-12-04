---
'@ecopages/core': minor
'@ecopages/react': minor
'@ecopages/react-router': minor
---

Hydrate React from two static bootstraps and data, with no JavaScript generated per Page or island. Every hydrating Page links `@ecopages/react/page-bootstrap` (or the router's bootstrap) and its own module; every Page with React islands also links `@ecopages/react/island-bootstrap` and each island's module. The bootstraps read `__ECO_PAGE_DATA__` and the attributes of each Island Host, import the module they name, and hydrate it. The Page and island modules are entries of the app-wide browser build, excluded from the HTML and preloaded with `<link rel="modulepreload">` for the module and the static chunks the build recorded for it.

Breaking changes, acceptable before 1.0:

- `ReactRouterAdapter` is `{ name, bootstrap, options? }`. `importPath`, `components` and `getRouterProps` are removed: a router ships one static bootstrap that calls `bootPage<TOptions>({ runtime: { hydrateRoot }, createTree(Page, data) })` from `@ecopages/react/page-hydration`, and its JSON `options`, typed by `ReactRouterAdapter<TOptions>`, reach it as `data.router`. `ecoRouter()` returns `bootstrap: '@ecopages/react-router/page-bootstrap'`, and `reactPlugin` fails with a message that names the missing `bootstrap` for an adapter written against the old shape.
- `__ECO_PAGE_DATA__` is `schemaVersion: 2`, `{ moduleUrl, props, tiers?, router? }`, and a hydrating Page always carries `moduleUrl`, router or not. Nothing reads a flat or `schemaVersion: 1` payload. `EcoPropsScript` and `@ecopages/react/serialize-page-data-script` write the new envelope.
- `createAppBrowserClientEntry` is removed from `@ecopages/core/integration`; declare a grouped file entry with `AssetFactory.createFileScript({ filepath, groupedBundle })`. A script asset can set `preload` to get `<link rel="modulepreload">` instead of a `<script>`, and `AssetPackageRole` gains `page-module`.
- The client navigation of `@ecopages/react-router` no longer reads the Page module from the bootstrap tag, which is the same module on every Page. The bootstrap tag is found by `data-eco-page-bootstrap`.

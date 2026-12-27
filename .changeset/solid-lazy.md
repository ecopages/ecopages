---
'@ecopages/solid': minor
'@ecopages/core': minor
---

A component of Solid's `lazy` now renders on the server and hydrates in the browser. Before, a render that had to hydrate one failed with `lazy() called but no asset manifest is set`. The page preloads its file, except for an island that waits for a trigger. Write the import in the call, as in `lazy(() => import('./chart'))`: the server render fails on a form it cannot read and names the file and line.

For authors of an Integration, core adds `build.exposeImport(specifier)` to build plugins, `toBrowserImportKey` and `resolveBrowserImport` to `@ecopages/core/integration`, and `walkScopedReferences` to `@ecopages/core/integration/browser-graph`.

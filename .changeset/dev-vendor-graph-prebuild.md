---
'@ecopages/core': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/mdx': minor
'@ecopages/react': minor
---

Build the complete dev vendor graph before the first response. `ecopages dev` scans the static imports of every `.script.` file, and of every Page the browser loads as a module, as compiled, so the JSX runtime that the tsconfig's `jsxImportSource` or a file pragma names is included, as are package stylesheets such as CSS Modules and package data files, joined with the browser entries Integrations declare through `getVendorEntries` and the persisted entries cache, and no request is served until the graphs build, so the first visit to a fresh dev server no longer reloads. Afterwards the graph changes only when a file or dependency changes: a browser import that is not reachable from a declared entry, such as one an Integration's plugin adds without declaring it, fails with an error naming the importer. The Ecopages JSX and MDX integrations now declare the JSX runtimes their compiled modules import. An Integration says which of its Pages the browser loads through the new optional `isBrowserPage` member of `DevTransformBundleContributor`; React claims every Page and MDX document it renders, and a Page no contributor claims renders on the server only, so its server-only imports stay out of the vendor graph.

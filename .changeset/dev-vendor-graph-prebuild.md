---
'@ecopages/core': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/mdx': minor
---

Build the complete dev vendor graph before the first response. `ecopages dev` plans every route as the production build does and scans the imports of the browser modules the plans load, the Page and island modules the Integrations hydrate included, and of every `.script.` file, with the compile the dev server serves, so whatever the compile adds, such as a JSX runtime, an MDX expression's dynamic import or a module Worker, is included, as are package stylesheets such as CSS Modules and package data files, joined with the browser entries Integrations declare through `getVendorEntries` and the persisted entries cache, and no request is served until the graphs build, so the first visit to a fresh dev server no longer reloads. Afterwards the graph changes only when a file or dependency changes: a browser import of an unchanged module that the graph does not hold fails with an error naming the importer. The Ecopages JSX and MDX integrations now declare the JSX runtimes their compiled modules import. A Page that renders on the server only adds none of its server-only imports to the vendor graph.

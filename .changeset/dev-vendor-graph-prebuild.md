---
'@ecopages/core': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/mdx': minor
---

Build the dev vendor graph before the first response. `ecopages dev` scans every `.script.` file with the compile the dev server serves, so whatever the compile adds, such as a JSX runtime, a dynamic import or a module Worker, is included, as are package stylesheets such as CSS Modules and package data files. These join the browser entries Integrations declare through `getVendorEntries` and the persisted entries cache, and no request is served until the graphs build. Startup loads no Page module, so its cost does not grow with the number of Pages. A first visit no longer reloads for anything the `.script.` files and declared entries reach. A package that only a Page module or an island module imports is found when that module is first served, which can reload the page that one time, and the persisted entries cache keeps it, so later starts build it before the first response. Afterwards a browser import of an unchanged module that the graph does not hold fails with an error naming the importer. The Ecopages JSX and MDX integrations now declare the JSX runtimes their compiled modules import.

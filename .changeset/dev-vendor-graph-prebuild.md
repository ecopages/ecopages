---
'@ecopages/core': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/mdx': minor
---

Build the dev vendor graph before the response that needs it, so a cold first visit no longer reloads. `ecopages dev` crawls the browser module closure of every `.script.` file at startup, and of every module a render registers, such as a hydrated Page module or an island, before that render's HTML is sent, using the compile the dev server serves, so whatever the compile adds, such as a JSX runtime, a dynamic import or a module Worker, is included, as are package stylesheets such as CSS Modules and package data files. Startup loads no Page module. The crawled packages join the browser entries Integrations declare through `getVendorEntries` and the persisted entries cache, which is versioned and keeps no entry that failed on its own. A page seen before costs no build. An edit that adds a bare import, or a change to installed packages, still rebuilds the graph, and a page that loaded the previous build reloads only when a file it loaded changed. `devPrewarmPaths` renders the listed Pages in the background after startup. The Ecopages JSX and MDX integrations now declare the JSX runtimes their compiled modules import.

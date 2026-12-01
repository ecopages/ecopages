---
'@ecopages/core': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/mdx': minor
'@ecopages/react': minor
'@ecopages/react-router': minor
---

Build the dev vendor graph before the response that needs it, so a cold first visit no longer reloads. `ecopages dev` crawls the browser module closure of every `.script.` file at startup, and of every module a render registers, such as a hydrated Page module or an island, before that render's HTML is sent, using the compile the dev server serves, so whatever the compile adds, such as a JSX runtime, a dynamic import or a module Worker, is included, as are package stylesheets such as CSS Modules and package data files. Startup loads no Page module. The crawled packages join the browser entries Integrations declare through `getVendorEntries` and the persisted entries cache, which is versioned and keeps no entry that failed on its own. A page seen before costs no build. A first visit compiles each module once, and React registers all the islands of a page in one call so their packages join one build. An edit that adds a bare import, or a change to installed packages, still rebuilds the graph, and a page that loaded the previous build reloads only when a file it loaded changed. Every dev page now carries the vendor graph version it was rendered at in `<meta name="eco-vendor-graph">`: a page whose files a rebuild changed before its HMR socket connected reloads on connect, and the browser and React routers make a full navigation to a page of another version instead of mixing two vendor builds. `devPrewarmPaths` renders the listed Pages in the background after startup. The Ecopages JSX and MDX integrations now declare the JSX runtimes their compiled modules import.

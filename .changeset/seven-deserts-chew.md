---
'@ecopages/core': patch
---

`ecopages start` from a complete build no longer reads the source tree, and renders what the build rendered. Through the file system it reads nothing outside `dist/` but installed packages, whether `srcDir` is `src` or the app root itself. A React or ecopages-jsx Page whose `dependencies()` stylesheets the build bundled into one Page stylesheet now gets that one stylesheet at start, with or without the source tree deployed, instead of a link per stylesheet. A list the build never rendered, such as one a Dynamic Page returns for one request, is served one link per stylesheet, with a warning. Routes and Html templates that are symlinks, and the Html and error-page templates, resolve as the build resolved them. Run `ecopages build` again after upgrading: `processed-assets.json` moves to format 8 and `server-modules.json` to format 3.

A folder link under the pages directory now contributes routes as if its files were there, under the link's path, in `ecopages build`, `ecopages start` and `ecopages dev`, where a file added to the linked folder is a route without a restart, and a file deleted from it leaves no stale route, server module or browser graph. A link that loops, one file reached through two links, and a link to a file outside the workspace each fail with an error naming the paths.

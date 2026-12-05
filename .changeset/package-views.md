---
'@ecopages/core': minor
---

A view a package holds, linked in a workspace or installed in `node_modules`, is now a View Reference named by its package key when the server entry imports it, as a view of the app is, so `ctx.render` and `app.static` build, load and hydrate it the same way in `ecopages dev` and from a build moved to another folder. `isExemptFromViewReference` takes only `entryPath`, `isIgnoredViewPath` is removed, and `findViewOwner` owns a file under `node_modules` too.

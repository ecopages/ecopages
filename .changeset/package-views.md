---
'@ecopages/core': minor
'ecopages': patch
---

Only `eco.page` makes a view: a file the server entry imports becomes a View Reference only when its default export is a literal `eco.page(...)` call in that file, directly or through a `const` it exports as default. A default-exported plain component, a barrel and a re-exported default import as themselves. A view a package holds, linked in a workspace or installed in `node_modules`, is now a View Reference named by its package key, as a view of the app is, so `ctx.render` and `app.static` build, load and hydrate it the same way in `ecopages dev` and from a build moved to another folder. `isExemptFromViewReference` takes only `entryPath`, `isIgnoredViewPath` is removed, `findViewOwner` owns a file under `node_modules` too, and `isViewModule` answers `true` only for an `eco.page` default.

The `ecopages` source launch preload (`types`, `preview --serve-only`) applies the same rule: it rewrites an import only of an `eco.page` default, from a package as from the app.

---
'@ecopages/core': minor
'ecopages': minor
---

Only `eco.page` makes a view, and a view from a package is a View Reference.

- A script file the server entry imports becomes a View Reference only when its default export is a literal `eco.page(...)` call in that file, directly or through a `const` it exports as default. A default-exported plain component imports as itself, and so does a file that re-exports another module's default. A barrel is an ordinary module, but its own import of a view still becomes a View Reference; import a view from the file that declares it. A `.html` or `.mdx` view is still a view as a file.
- A script route file, and a view loaded through a View Reference by `app.static`, an error-page helper or `ctx.render`, must default-export the `eco.page(...)` call its file holds: a Page a wrapper function in the file returns fails with the literal-call message. A component passed directly, and a loader the app writes, are not checked. The identity transform marks that call's identity with `defaultExport: true` (`ComponentIdentity.defaultExport`).
- A view a package holds, linked in a workspace or installed in `node_modules`, is a View Reference named by its package key, as a view of the app is, so `ctx.render` and `app.static` build, load and hydrate it the same way in `ecopages dev` and from a build moved to another folder. The identity transform and the JSX setup now apply to an Integration-owned module under `node_modules`.
- With `externalPackages`, a declared package stays external only when its import resolves, under Node's ESM conditions, to a file Node loads natively; a package whose export is source, such as an `import`-only `.tsx` export or an `.html` file, is compiled in the graph.
- The literal call is read whatever comments or spaces separate `eco`, `.` and the factory, and `eco[name](...)` is never one.
- In `ecopages dev`, an edit that makes a view the server entry imports a plain module restarts the server, and the dev transform serves the modules of a package the process compiled, so a view of an installed package hydrates.
- `isExemptFromViewReference` takes only `entryPath`, `isIgnoredViewPath` is removed, `findViewOwner` owns a file under `node_modules` too, and `isViewModule` answers `true` only for an `eco.page` default.

The `ecopages` source launch preload (`types`, `preview --serve-only`) applies the same rule, from a package as from the app, and on Bun classifies the resolved file, so a view a package exports without its extension is rewritten too.

---
'@ecopages/core': minor
'ecopages': minor
---

Only `eco.page` makes a view, and a script view from a package is a View Reference.

- A script file the server entry imports becomes a View Reference only when its default export is a literal `eco.page(...)` call in that file, directly or through a `const` it exports as default. A default-exported plain component imports as itself, and so does a file that re-exports another module's default. A barrel is an ordinary module, but its own import of a view still becomes a View Reference; import a view from the file that declares it. A file that is not a script module (`.html`, `.mdx`) is still a view as a file.
- A script Filesystem Route must default-export the `eco.page(...)` call it holds: a Page a wrapper function in the file returns, or an `eco.component(...)`, fails with the literal-call message. The identity transform marks the identity of that call with `defaultPage: true` (`ComponentIdentity.defaultPage`), the same reading that classifies a view.
- A loader given to `app.static` or an error-page helper with a `filePath`, and the loader of a View Reference, must return the Page that file default-exports. A component passed directly and a loader without `filePath` are not checked.
- An `eco.page` script view a package holds, linked in a workspace or installed in `node_modules`, is a View Reference named by its package key, as a view of the app is, so `ctx.render` and `app.static` build, load and hydrate it the same way in `ecopages dev` and from a build moved to another folder. The identity transform and the JSX setup now apply to an Integration-owned module under `node_modules`. An `.html` or `.mdx` view of a package fails the build, naming the fixes. `ecopages dev` does not watch `node_modules`: restart it after editing an installed copy.
- With `externalPackages`, a declared package import resolves with the conditions of the runtime that runs the build (Node 24's defaults and its `--conditions`, `bun` under Bun). It is compiled with the app only when it resolves to TypeScript, JSX or an extension an Integration owns; any other file, and an import that does not resolve, stays external.
- The literal call is read whatever comments or spaces separate `eco`, `.` and the factory, and `eco[name](...)` is never one.
- In `ecopages dev`, an edit that makes a view the server entry imports a plain module restarts the server, and the dev transform serves the modules of an installed package that a registered entrypoint reaches, and no other file of it, so a view of an installed package hydrates.
- `isExemptFromViewReference` takes only `entryPath`, `isIgnoredViewPath` is removed, `findViewOwner` owns a file under `node_modules` too, and `isViewModule` answers `true` for an `eco.page` default, or for a file that is not a script module.

The `ecopages` source launch preload (`types`, `preview --serve-only`) applies the same rule, from a package as from the app, and on Bun classifies the resolved file, so a view a package exports without its extension is rewritten too.

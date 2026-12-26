---
'@ecopages/core': patch
---

A module added to the server graph after its first build, such as a route built in development, can import the named exports of a CommonJS module the graph already holds, such as one of a workspace package. A build plugin's `onResolve` gets `isRequire` for a `require()`, and an import of a declared package that resolves to an id with a query stays in the server build instead of loading at runtime. In such a variant, `import.meta.url` and a file named beside the source work as in the module itself.

A build plugin can set `runsFirst` to be asked before the alias resolver and the other app plugins, and may call `build.resolve()` in `onResolve`. A server module that names an installed compiled file by its absolute path leaves it to the runtime, as an import of its package does, and a standalone build copies that package, also when the graph loads another version of it by name.

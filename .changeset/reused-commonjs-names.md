---
'@ecopages/core': patch
---

A module added to the server graph after its first build, such as a route built in development, can import the named exports of a CommonJS module the graph already holds, such as one of a workspace package. A build plugin's `onResolve` gets `isRequire` for a `require()`, and an import of a declared package that resolves to an id with a query stays in the server build instead of loading at runtime.

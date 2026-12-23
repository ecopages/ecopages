---
'@ecopages/core': minor
---

Add `@ecopages/core/integration/browser-graph`, for an Integration that hydrates. `removeServerOnlyCode` removes server-only imports, the server-only options of `eco.page()` and the code only they used from a module before you compile it for the browser, and returns a source map. `createForeignBoundaryPlugin` replaces the Components of other Integrations that a browser module imports with a component of yours that keeps their server HTML.

---
'@ecopages/docs-kit': patch
'@ecopages/core': patch
---

`withDocs()` reads the site's `basePath` with core's rule, so a snapshot of the `versions` feature normalizes and rejects a `basePath` exactly as core does. `@ecopages/core/integration` exports `normalizeBasePath()` for a config wrapper that runs before `createApp()`.

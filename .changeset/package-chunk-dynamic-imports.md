---
'@ecopages/core': patch
---

Keep a module that only `import()` reaches out of its package's `vendor-*` chunk in the production browser build. The package chunk used to hold it, so every page fetched the dependencies it imports before anyone loaded it; it now gets a chunk that loads on demand, and the package chunk keeps the `import()`. A module imported both statically and dynamically stays in the package chunk.

---
'@ecopages/core': patch
---

A `.mts` or `.cts` module that components of two Integrations import, and that imports a Component of one of them, builds: it was read as JavaScript and did not parse. The same holds for what the `onLoad` of a build plugin returns for such a file without a `loader`.

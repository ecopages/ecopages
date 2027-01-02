---
'@ecopages/core': minor
---

The `eco-browser-build` meta is written only in a document that runs a script. `isSameBrowserBuild()` now accepts a next document that has neither the meta nor a script, so a router swaps it in instead of loading it in full.

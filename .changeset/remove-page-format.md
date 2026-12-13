---
'@ecopages/core': patch
'@ecopages/mdx': patch
'@ecopages/react': patch
'@ecopages/ecopages-jsx': patch
'@ecopages/docs-kit': patch
---

`build.pageFormat`, added in 0.13.0, is removed: every Page is written as `<page>/index.html` and addressed as `/<page>/`. A config that still sets it fails with an error naming it. `toPagePath()` no longer reads a build define or process state, so it also works in a browser test that has none.

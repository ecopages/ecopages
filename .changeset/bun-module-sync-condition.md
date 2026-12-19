---
'@ecopages/core': patch
---

Server builds that run on Bun 1.5.0 or later now resolve packages with the `module-sync` export condition, as that Bun does at run time. A standalone `dist/` also copies what Bun loads with and without it, so it runs on Bun 1.5 and on earlier versions.

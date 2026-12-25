---
'@ecopages/content-processor': patch
---

`getEntry()`, `getComponent()` and `loadComponent()` answer 404 for a slug such as `constructor`, which they took for an entry. A content file whose name has a quote, a backslash or a line break, such as `it's-new.mdx`, no longer breaks the build.

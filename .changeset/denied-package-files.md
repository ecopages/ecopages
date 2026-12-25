---
'@ecopages/core': patch
---

The development server refuses a file it does not serve, such as `.env.json`, in the packages browser code imports too, whether the package exports the file or one of its modules imports it. The import fails with an error that names the file and what imports it.

An import such as `#name` that `package.json` maps to another package resolves again when the importing package is reached through a link.

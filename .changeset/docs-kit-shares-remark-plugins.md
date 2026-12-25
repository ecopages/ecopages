---
'@ecopages/docs-kit': patch
---

`markdownTwinFile()`, `searchIndexFile()` and `collectionSearchIndexFile()` run the `remarkPlugins` you gave `withDocs()`, so you no longer pass the same list to each route file. A list given to one of them still replaces it.

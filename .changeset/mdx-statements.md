---
'@ecopages/mdx': patch
---

The loader `createMdxLoaderPlugin()` of `@ecopages/mdx/core/loader` returns has `compile(filePath)`, which gives the script a document compiles to, with every plugin applied, from the cache the builds share.

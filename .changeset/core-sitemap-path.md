---
'@ecopages/core': minor
---

`appConfig.sitemapPath` is the Site Path of the sitemap the build writes, such as `/sitemap.xml`, with each segment of `sitemap.fileName` percent-encoded, or `null` when it writes none. `eco.serve.mjs` records it, so a Page rendered at request time under `ecopages start`, which has no `sitemap` config, can still link the sitemap.

---
'@ecopages/core': patch
---

`ecopages start` with another `ECOPAGES_BASE_URL` than the build now serves `sitemap.xml` and Generated Files such as `llms.txt` with the runtime origin, as it already did for pages. They are rendered again in memory once at startup, without writing into `dist/`; a static host and `ecopages preview` still serve the files as built.

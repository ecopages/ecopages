---
'@ecopages/docs-kit': minor
---

Spell every docs page URL in the app's `build.pageFormat`. `docs.urls.page()` now returns `/docs/guides/intro/` by default, and the sidebar, breadcrumbs, previous and next links, search records, the `llms.txt` links of a site without Markdown twins and the 404 page's link to the first page use it, so each links to the URL the build writes without a redirect. Markdown twins stay at `/docs/guides/intro.md`. To keep URLs without a trailing slash, set `build: { pageFormat: 'file' }` in `eco.config.ts`.

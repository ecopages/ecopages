---
'@ecopages/docs-kit': minor
---

`defineDocs({ root })` sets the Site Path the docs pages and their Markdown twins are served under: `/docs` by default, another prefix such as `/wiki`, or `/` for the site root. It is normalized, so `'wiki/'` and `'./wiki'` mean `/wiki` and `''` means `/`, and a `..` segment, a query or hash, or a URL with a scheme fails when the config loads. The route files move with it (`src/pages/<root>/[...slug]/index.tsx` and `<root>/[...slug].md.file.ts`); `llms.txt`, the search index and `/404.md` stay at the site root. `docs.root` gives the normalized value, and the `DOCS_ROOT` constant is removed.

`defineDocs({ labels })` replaces the kit's fixed wording, such as the Docs breadcrumb, the search palette's label and placeholder and the sidebar's names, for a site whose content is not called docs; `DEFAULT_DOCS_LABELS` holds the defaults. `docsLayoutCrumbs()` now takes `docs` first, `DocsSidebarTriggers` takes `docs`, and `buildDocsCrumbs()` takes a `label` option. The not-found page's link to the first page now reads "Documentation index", as in `/404.md`.

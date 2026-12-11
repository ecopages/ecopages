---
'@ecopages/docs-kit': minor
---

Add page badges. A page sets `badge: <key>` in its frontmatter to show a badge beside its sidebar link, above its article, in its search results and in its `llms.txt` link text. The kit has `experimental`, a warning with a flask icon, and `deprecated`, a danger; the new `badges` option of `defineDocs()` adds badges (`{ label, icon?, tone? }`, where `tone` is `neutral`, `info`, `success`, `warning` or `danger`), replaces a kit badge whole, icon included, or removes one with `false`, and a page naming a key no badge has fails the build. `docs.badges` holds `ResolvedDocsBadge`s, `docs.badge(key)` looks one up, marked `kit` for the kit's own, `DocsNavItem` carries the badge key, `SearchRecord` the label, and `DocsBadge` renders one. The search index version changes, so rebuild the site. Badge tones render as radiant-ui's badge variants, so `@ecopages/docs-kit` now needs `@ecopages/radiant-ui` 0.8.7 or later.

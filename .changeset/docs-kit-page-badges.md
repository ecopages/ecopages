---
'@ecopages/docs-kit': minor
---

Add page badges. A page sets `badge: <key>` in its frontmatter to show a badge beside its sidebar link and breadcrumb, above its article, in its search results and in its `llms.txt` link text. The kit has `experimental`, with a flask icon, and `deprecated`; the new `badges` option of `defineDocs()` adds badges (`{ label, icon?, tone? }`), replaces the kit's, or removes one with `false`, and a page naming a key no badge has fails the build. `DocsNavItem` and `DocsCrumb` carry the badge key, `SearchRecord` the label, and `DocsBadge` renders one. The search index version changes, so rebuild the site.

---
'@ecopages/docs-kit': minor
---

Support a second content collection and a site's own header extras: `collectionSearchIndexFile()` writes a search index of its own for another collection, at the Site Paths and sections the site gives, which `docsLayout()` loads with its `searchIndex` option; `DocsLayout` takes `crumbs` to replace the breadcrumb it builds from `nav`; both layouts take an `afterBrand` slot, such as a version badge; and the header marks its text and icon links `docs-site-header__link` and `docs-site-header__social`. On narrow screens the header's search trigger keeps its width and drops the shortcut hint instead of overlapping the brand.

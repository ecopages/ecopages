---
'@ecopages/docs-kit': minor
---

`docsPage()` takes a `dependencies` option, one set for every page or a function of the entry, merged after the entry's own, for the islands and Browser Scripts a page's MDX needs. `layout.component` renders a Layout of the site's own instead of the kit's docs layout, in `docsPage()` and in `docsErrorPage()`, where it can be the site's homepage Layout.

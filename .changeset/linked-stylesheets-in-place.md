---
'@ecopages/core': patch
'@ecopages/postcss-processor': patch
---

Show an edit to a stylesheet of a linked workspace package that a stylesheet of the app imports. With Tailwind's PostCSS plugin and no `postcss-import`, the edit did not reach the open page. With `postcss-import`, it restarted the dev server. Both now update the CSS in place, and the page keeps its state. A stylesheet that a module or a page also uses still restarts the server.

A custom Processor: `invalidateStylesheets` now also receives the changed stylesheets, and `transformStylesheet` can return what it scanned as `contentSources`, so core watches the linked packages that hold them.

---
'@ecopages/postcss-processor': patch
---

A stylesheet follows edits to the file its `@reference` names in development when an unquoted `url()` that holds `/*`, such as `url(./a/*.png)`, stands before it.

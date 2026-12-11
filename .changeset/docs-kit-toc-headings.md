---
'@ecopages/docs-kit': minor
---

Add the `toc` option to `docsLayout()` and `DocsLayout`: `headings` selects the headings the table of contents lists (`h2,h3` by default) and `exclude` leaves out those matching it or inside an element that does, `[data-toc-exclude]` by default, so a live demo's headings stay out of the list. `docsTocHeadingSelector()` builds the selector.

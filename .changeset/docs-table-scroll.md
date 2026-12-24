---
'@ecopages/docs-kit': minor
---

Put each Markdown table in `<div class="docs-table-scroll" tabindex="0" role="group">`, named after the heading above it. The table fills the article, and the element around it scrolls sideways when the table is wider than the page and can be reached with the keyboard.

Every docs site gets this markup, so check your `table` styles. If they make the table itself scroll, as the `prose.css` of the docs starter did, change two rules:

- On `table`, remove `block` and `overflow-x-auto` (`display: block`, `overflow-x: auto`). Until you do, the table still scrolls by itself, its rows do not fill a wide page, and the new tab stop does nothing.
- Move the margin, the border, the rounded corners and the ring from `table` to `.docs-table-scroll`.

The kit wraps Markdown tables only. A `<table>` written as JSX no longer scrolls once `overflow-x-auto` is gone: put it in `<div class="docs-table-scroll" tabindex="0" role="group" aria-label="...">` yourself. If a rehype plugin or a component of your site already wraps tables, remove it, or each table gets two wrappers.

---
'@ecopages/docs-kit': patch
---

Put each Markdown table in `<div class="docs-table-region">`, a region the keyboard reaches and that scrolls sideways when the table is wider than the page. If your stylesheet makes tables scroll with `display: block`, as the docs starter's `prose.css` did, their rows do not fill a wide page: remove `block`, `overflow-x-auto` and the border and margin from the `table` rule, and set the border and margin on `.docs-table-region`.

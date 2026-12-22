---
'@ecopages/kitajs': minor
---

`AutoSuspense` from `@kitajs/html/suspense` now works in Kita Pages, Layouts, the Html template and Components. A Page with `stream: true` sends each fallback first; any other render waits and puts the content in place.

Several children that a Kita file passes to a component of another Integration now arrive as markup, as a single child already did. Before, the other Integration received an array of strings and could show the tags as text. Kita does not escape text, so escape user input among those children with Kita's `escapeHtml`, as in the rest of a Kita file.

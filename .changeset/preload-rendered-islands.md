---
'@ecopages/core': patch
'@ecopages/react': patch
---

Preload the module of a React island only on a page that shows the island. A page that declares an island and does not render it, such as one behind a condition, made the browser download the island's JavaScript for nothing. A page with `stream: true` still preloads every island it declares while its content is on the way, since a late part can show any of them.

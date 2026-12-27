---
'@ecopages/core': patch
---

A production server spends less time on a large page: it no longer parses the finished HTML to add the `eco-browser-build` meta. The meta is now the first element of `<head>`, where it was the last, and a copy in your own markup stays in the page, unused. It also gets past large inline scripts faster, such as the data of server components.

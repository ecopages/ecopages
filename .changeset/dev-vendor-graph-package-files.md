---
'@ecopages/core': minor
---

The dev server's startup scan enumerates every bare import of a browser module, including a package stylesheet such as a CSS Module and a package data file, so the vendor graph is complete before the first response. Before, the first request for a module that imported one answered 500 with "is not in the vendor graph".

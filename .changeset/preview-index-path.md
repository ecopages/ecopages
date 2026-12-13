---
'@ecopages/core': patch
---

`ecopages preview` answers `/index` and `/index/` with a 404, as `ecopages dev` and `ecopages start` do, instead of serving the home page there; an `index.html` is only ever a directory index.

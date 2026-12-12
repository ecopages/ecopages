---
'@ecopages/core': patch
---

A view that `app.ts` renders through `ctx.render()` and that imports a module `app.ts` imports too, such as a registry of views, now receives the real views that module exports. Before, the production build gave it View References, and the view rendered `[object Object]` where it used one.

---
'@ecopages/core': patch
---

`app.group('/', ...)` can hold a route at `/`. It failed with `Invalid route path for GET: ""`, in both forms of `app.group()`.

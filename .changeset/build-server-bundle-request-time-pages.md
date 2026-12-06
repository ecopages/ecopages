---
'@ecopages/core': patch
---

`ecopages build` now emits the server bundle whenever a Page needs a server at run time: a Page with `cache: 'dynamic'`, a revalidating `cache` (an object or a function) or Page middleware, and a Page, an HTML Page included, that declares no `cache` while the app's `cache.defaultStrategy` is `'dynamic'` or revalidating. An app whose only server need was such a Page used to build a static-only `dist/` that `ecopages start` refused and `ecopages preview` answered with a 404 for that Page, so it needed a dummy Endpoint.

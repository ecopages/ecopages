---
'@ecopages/core': patch
---

When neither `baseUrl` nor `ECOPAGES_BASE_URL` is set, `ecopages dev` now uses the origin it listens on, after any port fallback, instead of `http://localhost:3000`, so absolute URLs a page or Generated File builds in development point at the running server. `ecopages build` and `ecopages start` are unchanged.

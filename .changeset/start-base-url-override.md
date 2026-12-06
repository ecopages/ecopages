---
'@ecopages/core': minor
---

`ECOPAGES_BASE_URL` now wins over the config's `baseUrl` at a production start (`ecopages start` or `node dist/server/app.mjs`). It sets the canonical links, the request origin and the host the server answers, so one build can serve another origin. Under `dev`, `build` and `preview` the config's `baseUrl` still wins and the variable only fills an unset one.

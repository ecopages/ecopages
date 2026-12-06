---
'@ecopages/core': minor
---

`ECOPAGES_BASE_URL` now wins over the config's `baseUrl` at a production start (`ecopages start` or `node dist/server/app.mjs`). It sets the canonical links, the request origin and the host the server answers, so one build can serve another origin. Pages pre-rendered at build, `sitemap.xml` and robots keep the build's `baseUrl`; only pages rendered at request time use the variable's origin. When it names another host, the config's own host is no longer allowed: list it in `allowedHosts` to keep answering it. Under `dev`, `build` and `preview` the config's `baseUrl` still wins and the variable only fills an unset one.

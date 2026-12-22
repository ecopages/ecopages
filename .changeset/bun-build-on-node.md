---
'@ecopages/core': patch
---

A `dist/` built with `--runtime bun` starts with `node dist/server/app.mjs` too. The build left `ws` and `undici` out of `dist/server/node_modules`, because Bun lists both as built-ins, so Node failed with `Cannot find package 'ws'`.

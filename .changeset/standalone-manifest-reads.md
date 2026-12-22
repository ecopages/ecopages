---
'@ecopages/core': patch
---

Builds that copy a workspace or linked package into `dist/server/node_modules` read its `package.json` once instead of once per resolved import, so `ecopages build` spends less time on the standalone copy in a monorepo.

---
'@ecopages/core': patch
---

An app entry run directly with `--dev`, such as `node app.ts --dev`, now runs in development whatever `NODE_ENV` the environment sets, as `ecopages dev` already did. Before, it kept an explicit `NODE_ENV`, so `NODE_ENV=production` gave production browser builds beside the HMR client.

---
'@ecopages/core': patch
---

Include Endpoint files (`pages/**/*.api.*`) in the server entry graph scan during `ecopages build` so views imported only by Endpoints are recorded in `server-modules.json` and have their production stylesheets, scripts, and island modules built.

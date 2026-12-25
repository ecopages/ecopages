---
'@ecopages/core': patch
---

The error about browser code that uses a file such as `.env.json` names the importing file correctly when the app is in a folder with a `#` in its name, and suggests reading the value in the page's `props`. In development, a browser script that calls `require('./.env.json')` now shows this error too.

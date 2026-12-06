---
'@ecopages/core': patch
---

`ecopages start` no longer lists the app's whole `node_modules` folder on its first request. A start keys a file of a linked workspace package from the packages the build recorded, so a build from an earlier version fails startup and asks for `ecopages build` again.

A start now accepts a `createApp({ configFile })` that names the config through a second link, as the build did, without reading the source config, so it also starts when the source tree is not deployed.

A start imports each server module from the file the `dist/` check validated, so a module that links out of `dist/` fails there too.

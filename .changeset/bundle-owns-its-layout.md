---
'@ecopages/core': minor
'ecopages': minor
---

A production build owns its layout: `ecopages start` and `node dist/server/app.mjs` take the client output and the config from the selected `dist/`, never from the working directory or from a root inferred from the config. Starting from the folder above the app, as `ecopages start --dist-dir app/dist` or `node app/dist/server/app.mjs`, now works. So does a relative `createApp({ configFile })`, which now resolves against the folder the build ran in, wherever the server starts.

`ecopages start` and the server's serve config loader check the server entry and the serve config that `dist/server/manifest.json` names before they run or import them: a file outside `dist/`, or a link out of it, fails with a message naming it. `loadEcoPagesConfig({ directories })` in a host that runs an emitted server graph fails when `directories.distDir` names an output other than the graph's own.

Breaking, acceptable before 1.0: `dist/server/processed-assets.json` is now format 9 and names each output relative to `dist/`, so a build from an earlier version fails `ecopages start` and asks for a new build. `@ecopages/core/cli` no longer exports `resolveEmittedEcoConfigPath`. It exports `resolveProductionEmittedConfig`, which reads the config from the deploy manifest.

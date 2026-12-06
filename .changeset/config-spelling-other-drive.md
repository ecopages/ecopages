---
'@ecopages/core': patch
---

On Windows, a `createApp({ configFile })` path on another drive than `dist/` is no longer written into `dist/server/manifest.json` as an absolute path of the build machine. `ecopages start` rejects that path, as it rejects any path the build did not record; name the config by a path on the drive of `dist/`.

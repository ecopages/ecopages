---
'@ecopages/core': minor
---

Add `getBasePath()` to `@ecopages/core` and `@ecopages/core/client`, next to `getBaseUrl()`: the app's normalized `basePath`, `''` at the origin root and `/repo` for `basePath: 'repo/'`. It gives the same value on the server and in the browser, and throws when called before `createApp()` finalized the config, as `getBaseUrl()` does. The public `EcoPagesAppConfig` now carries `build.pageFormat`, and `@ecopages/core/integration` exports `formatPagePath()` for Integrations that spell a Page path from the config.

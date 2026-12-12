---
'@ecopages/core': minor
---

Add `getBaseUrl()`, exported from `@ecopages/core` and `@ecopages/core/client`: the app's effective `baseUrl` on the server, after `ECOPAGES_BASE_URL` and the origin `ecopages dev` binds, and `location.origin` in the browser. `toAbsoluteUrl(path)` now builds on it, so a Page no longer passes `appConfig.baseUrl`; a second argument still names another origin. On the server, `getBaseUrl()` throws when it is called before `createApp()` finalized the config, such as at the top level of a module.

---
'@ecopages/core': minor
'@ecopages/browser-router': minor
'@ecopages/react-router': minor
---

Keep client navigation inside the app's `basePath`. The link and GET form policies decline a URL outside it with the new reason `'outside-base-path'`, and `fetchNavigationPage()` returns `null` for a page that redirects outside it. Browser-router's `navigate()` and react-router's navigation load such a URL as a full document instead of swapping it in, since another app on the origin may own it, and browser-router's prefetch skips it.

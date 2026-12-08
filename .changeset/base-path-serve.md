---
'@ecopages/core': minor
---

Serve and emit a site under its `basePath`. Every URL core emits (asset, script and stylesheet URLs, root-relative `url()` in inline CSS, sitemap locations and `robots.txt` rules) carries the Base Path, and `ecopages dev`, `start` and `preview` serve the app under it: `/sub` redirects to `/sub/` with 308, and a path outside the prefix answers a plain 404. Routes, `headers` sources, WebSocket routes and `sitemap.exclude` match the Site Path, the path below the Base Path, while handlers, middleware and `app.onError` see the public URL. `dist/client` keeps the export without the prefix, for a host that maps it to the folder. The dev-internal endpoints `/assets/__eco_dev__`, `/assets/vendors` and `/_hmr` stay at the origin root.

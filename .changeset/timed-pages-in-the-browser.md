---
'@ecopages/core': minor
---

A page with `cache: { revalidate }` shows its new version to a returning visitor as soon as you invalidate it. The browser used to keep its own copy for `revalidate` seconds, which `invalidateByTags()` and `invalidateByPaths()` could not reach.

These pages are now sent `Cache-Control: public, max-age=0, s-maxage=<revalidate>, must-revalidate` with an `ETag`, in place of `public, max-age=<revalidate>, stale-while-revalidate=<2 × revalidate>`. The browser asks the server on every visit, and an unchanged page answers `304` with no body. A CDN may still serve its copy for `revalidate` seconds, so purge it when you invalidate. It no longer serves a page past that time while it fetches a new one; if you relied on that, set the header for those pages at the CDN.

`@ecopages/browser-router` keeps such a page in memory for `revalidate` seconds, as before. It reads the time from a new `x-ecopages-revalidate` response header, so let that header through if a proxy filters headers.

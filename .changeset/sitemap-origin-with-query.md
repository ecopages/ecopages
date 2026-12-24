---
'@ecopages/core': patch
---

A `sitemap.extraUrls` entry that is the app's own origin followed directly by a query or a hash, such as `https://example.com?x=1`, now moves to the new origin too when the app starts with another `ECOPAGES_BASE_URL` than it was built with.

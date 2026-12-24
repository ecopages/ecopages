---
'@ecopages/core': patch
---

Keep the trailing slash of a `sitemap.extraUrls` entry. It was removed, so the URL of a Dynamic Page listed there, such as `/posts/hello/`, was one that redirects. Remove the slash from an entry for a file or an endpoint if you wrote one.

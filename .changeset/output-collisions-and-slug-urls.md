---
'@ecopages/core': patch
'@ecopages/docs-kit': patch
---

- A static export fails, naming both, when a Page or an `app.static()` route would replace a file of `public/`, the `robots.txt` the config writes or the sitemap file, instead of silently keeping the Page's file.
- A file you ship in `public/` replaces the default `robots.txt` (no `robotsTxt` set) and the built-in 404 and 500 pages, in the build and in dev, preview and start. A `robots.txt` Page or `app.static('/robots.txt')` route does too, instead of failing naming a `robotsTxt` setting you never made. When you also configured that output (`robotsTxt`, an enabled sitemap, or your own error page), the build fails naming both sources.
- docs-kit percent-encodes each segment of a page's slug into the URLs it writes, so a docs file named `c# intro.mdx` or `100%.mdx` links to its page instead of to a fragment or a broken escape. The Params its routes list stay decoded.

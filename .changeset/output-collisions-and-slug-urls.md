---
'@ecopages/core': patch
'@ecopages/docs-kit': patch
---

- A static export fails, naming both, when a Page or an `app.static()` route would replace a file of `public/`, the `robots.txt` the config writes or the sitemap file, instead of silently keeping the Page's file.
- docs-kit percent-encodes each segment of a page's slug into the URLs it writes, so a docs file named `c# intro.mdx` or `100%.mdx` links to its page instead of to a fragment or a broken escape. The Params its routes list stay decoded.

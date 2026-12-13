---
'@ecopages/core': patch
---

Fix how a Page's path, its file and its URL agree in the build, `ecopages dev`, `ecopages start` and `ecopages preview`:

- A Page whose name holds a dot that looks like an asset extension, such as `src/pages/node.js.tsx`, is answered at `/node.js` (a 308 to `/node.js/`) instead of being treated as a file request. A `public/` file at the same path fails the build, as it does for an endpoint.
- A `[slug]` Page listed with the Param `café` is written to `blog/café/index.html`, listed in the sitemap as `/blog/caf%C3%A9/` and rendered with `slug === 'café'`, the file a static host serves for that URL. Params are decoded values: `buildSegmentPath()` percent-encodes each one into the path, so `100%` and a value with `?` or `#` work, and a value listed already encoded (`caf%C3%A9`) is a Param that holds those characters.
- `app.static('/feed.xml', View)` keeps its file name, as `/feeds/:name.xml` does: it is served at `/feed.xml` without a redirect and written as `feed.xml`. A literal final segment claims a file only with a known static extension, so `app.static('/docs/api.reference', View)` stays a Page.
- `ecopages preview` serves the generated Page for `/guide` when `public/guide.html` also exists, and keeps the file at `/guide.html`, as `dev` and `start` do. It also redirects `/site//guide/` and `/site/guide//` to `/site/guide/`, as they do.
- A static export fails, naming both routes, when two Pages write the same file, such as `guide.tsx` and `app.static('/guide/index.html', View)`, instead of keeping the last one written.
- Only a Page named with a known static extension (`node.js.tsx`) is answered like a file request. A dotted name such as `api.reference.tsx` ranks like any route, so `/docs/[slug]` still answers `/docs/api.reference` before `/[section]/api.reference`.

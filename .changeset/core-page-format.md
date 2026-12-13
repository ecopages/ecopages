---
'@ecopages/core': minor
---

Add `build.pageFormat: 'directory' | 'file'`, which sets both the output file and the URL of every Page whose route has no file extension. The default, `'directory'`, writes `<route>/index.html` and addresses the Page as `/<route>/`; `'file'` writes `<route>.html` and addresses it as `/<route>`. The source file name no longer matters, so `about.tsx` and `about/index.tsx` both write `about/index.html`.

This changes the URLs of existing sites: `/about` is now `/about/`, and a Page from a file such as `about.tsx` is written as `about/index.html` instead of `about.html`. The sitemap lists the new URL, and `ecopages dev`, `preview` and `start` redirect the other spelling to it with a 308 that keeps the query, also under a `basePath`. Routes that end in an extension (`llms.txt`, `feed.xml`, `*.md`, Generated Files) keep their names, and so do `404.html` and `500.html`. To keep the URLs without a trailing slash and the `<route>.html` files, set `build: { pageFormat: 'file' }` in `eco.config.ts`.

`toPagePath(path)`, exported from `@ecopages/core` and `@ecopages/core/client` next to `withBasePath()`, spells a Page path in the app's format; link to a Page with `withBasePath(toPagePath('/about'))`, and build a canonical URL your HTML template writes with `toAbsoluteUrl(toPagePath(path))`. The public `EcoPagesAppConfig` carries `build.pageFormat`, and `@ecopages/core/integration` exports `formatPagePath()` for Integrations that spell a Page path from the config. The page cache keys a Page without its trailing slash, so `invalidateByPaths()` finds it from either spelling.

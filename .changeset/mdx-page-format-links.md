---
'@ecopages/mdx': minor
'@ecopages/react': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/docs-kit': minor
---

Spell root-relative Page links in MDX content in the app's `build.pageFormat`, as well as under its `basePath`. A Markdown link, link definition or literal JSX `<a href>` whose last path segment has no file extension, such as `[Routing](/docs/core/routing#paths)`, is written `/docs/core/routing/#paths` by default and `/docs/core/routing#paths` with `pageFormat: 'file'`, so it links the URL the build writes instead of one the server redirects. Images, links with a file extension (`/llms.txt`), absolute URLs, relative paths, fragments, JSX expressions and Component props are written as before. docs-kit Markdown twins and the Markdown its search index reads follow the same rule. `remarkBasePathLinks` from `@ecopages/mdx/core/base-path-links` applies the rule and takes an optional `pageFormat` beside `basePath`, `'directory'` when omitted; `contentLinkUrl()` there gives the URL it writes.

---
'@ecopages/core': patch
'@ecopages/mdx': patch
'@ecopages/react': patch
'@ecopages/ecopages-jsx': patch
'@ecopages/docs-kit': patch
---

`build.pageFormat`, added in 0.13.0, is removed: every Page is written as `<page>/index.html` and addressed as `/<page>/`. A config that still sets it fails with an error naming it. `toPagePath()` no longer reads a build define or process state, so it also works in a browser test that has none. Everything 0.13.0 added for the option goes with it:

- the `PageFormat` type, exported from `@ecopages/core` and `@ecopages/core/client`;
- `formatPagePath()`, exported from `@ecopages/core/integration`; use `toPagePath()`;
- `build` on the public `EcoPagesAppConfig`, which held only `pageFormat`;
- the `pageFormat` option of `remarkBasePathLinks()` and `contentLinkUrl()` from `@ecopages/mdx/core/base-path-links`, and of the MDX loader plugin options of `@ecopages/mdx`, `@ecopages/react` and `@ecopages/ecopages-jsx` (`createMdxLoaderPlugin()`); a Page link is always spelled with a trailing slash.

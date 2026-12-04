---
'@ecopages/core': minor
'@ecopages/react-router': minor
---

The production build runs one app-wide browser build and emits shared `vendor-ecopages-*` chunks for Ecopages packages. Remove per-script `minify`, `treeshaking`, `define` or `excludeAppBuildPlugins` options that differ from the app defaults. The build also fails if it reaches two installed copies of an Ecopages package and reports both package roots so you can align their versions.

After a deploy, the first link an open tab follows into the new build loads the full page. Custom navigation runtimes can compare documents with `isSameBrowserBuild` from `@ecopages/core/client`.

---
'@ecopages/postcss-processor': patch
---

A `postcss.config` file that fails to load fails the build, and shows its error in development, instead of leaving the stylesheets unprocessed. In development the config is loaded again when it is saved.

`plugins` in the config also accepts plugin names with their options, such as `{ autoprefixer: {} }`, with `false` to leave one out. The plugins are resolved from the app.

---
'@ecopages/postcss-processor': minor
---

A `postcss.config` file in the app root that fails to load, or exports no `plugins`, fails the build, and shows its error in development. Before, it only logged a message: the stylesheets were left unprocessed, or processed with the plugins of the processor options.

A `postcss.config` in the app root replaces the plugins of the processor options, a preset included. If the file belongs to another tool, move it out of the app root. Otherwise export the preset's plugins from it.

A config can now be a function, which gets `env` and `cwd`. Such a config was ignored with a warning and a preset in the processor options stayed in use; now the plugins the function returns replace the preset.

`plugins` in the config also accepts plugin names with their options, such as `{ autoprefixer: {} }`, with `false` to leave one out. The plugins are resolved from the app. In development the config is loaded again when it is saved.

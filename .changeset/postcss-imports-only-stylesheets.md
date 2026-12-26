---
'@ecopages/postcss-processor': patch
---

The `postcss-import` of the Tailwind presets inlines only `.css`, `.pcss` and `.postcss` files, and never a file whose name starts with a dot. An `@import` of any other file put its content into the published CSS; it now stays in the CSS as `@import url(...)`, with a warning that names the file. With the v4 preset, an `@import` or `@reference` that only Tailwind resolves fails instead.

A `@plugin` or `@config` that names a file that can hold secrets, such as `.env.json`, now fails before the file is read. Before, a file that did not parse showed its content in the error.

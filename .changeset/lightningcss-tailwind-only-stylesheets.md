---
'@ecopages/lightningcss-processor': patch
---

With the Tailwind v4 preset, an `@import` or `@reference` of a file that is not a `.css`, `.pcss` or `.postcss` file, or whose name starts with a dot, now fails with an error that names the file. This covers paths, packages, folders with a `style` field and the `#` imports of `package.json`. Before, the content of the file was put into the published CSS. Import a stylesheet, or remove the `@import`.

A `@plugin` or `@config` that names a file that can hold secrets, such as `.env.json`, now fails before the file is read. Before, a file that did not parse showed its content in the error.

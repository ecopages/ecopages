---
'@ecopages/lightningcss-processor': patch
---

With the Tailwind v4 preset, an `@import` of a file that is not a `.css` file, or whose name starts with a dot, now fails with an error that names the file. Before, its content was put into the published CSS. Import a `.css` file, or remove the `@import`.

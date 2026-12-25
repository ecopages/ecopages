---
'@ecopages/postcss-processor': patch
---

The `postcss-import` of the Tailwind presets inlines only `.css` files, and never a file whose name starts with a dot. An `@import` of any other file put its content into the published CSS; it now stays in the CSS as `@import url(...)`, with a warning that names the file.

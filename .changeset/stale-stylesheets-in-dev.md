---
'@ecopages/core': patch
'@ecopages/postcss-processor': patch
---

Show the current CSS after a stylesheet edit in development in four cases that kept old styles on the page:

- An edit to a partial of the main Tailwind stylesheet now also refreshes the main stylesheet when other stylesheets of the app use `@apply`. With the Lightning CSS preset only those others were rebuilt.
- With the PostCSS Tailwind v4 preset, stylesheets that use `@apply` follow edits to the `@theme inline`, `@utility` and `@custom-variant` rules of the main stylesheet and its imports. When those files are in a linked workspace package, an edit restarts the development server.
- A stylesheet file that an Integration puts inline in the page is refreshed too.
- When a stylesheet and every stylesheet that reads it fail together, the error is shown.

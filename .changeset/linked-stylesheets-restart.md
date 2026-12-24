---
'@ecopages/core': patch
---

Restart the development server on every edit to a stylesheet of a linked workspace package that the app's CSS reads. Some edits went unnoticed, and the page kept the old CSS until a restart by hand: with Tailwind's PostCSS plugin and no `postcss-import`, one to any stylesheet the app imports; with every Processor, one to a stylesheet that a package's own stylesheet or a `<style>` of an HTML Page imports.

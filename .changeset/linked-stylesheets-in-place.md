---
'@ecopages/core': patch
---

Show an edit to a stylesheet of a linked workspace package that a stylesheet of the app imports. With Tailwind's PostCSS plugin and no `postcss-import`, the edit did not reach the open page. With `postcss-import`, it restarted the dev server. Both now update the CSS in place, and the page keeps its state.

An edit to a stylesheet that a linked package's own stylesheet imports, or that a `<style>` of an HTML Page imports, now restarts the dev server. Before, the page kept the old CSS until a restart by hand. A stylesheet that is also read by a module, a page or a `<style>` restarts the server as well.

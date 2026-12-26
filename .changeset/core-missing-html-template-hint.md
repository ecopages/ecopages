---
'@ecopages/core': patch
---

The `Missing Html template` error no longer suggests a file that can build empty pages. In an app with MDX only, it now says to write `src/includes/html.mdx` as MDX markup, with no `export default`, or to add `src/includes/html.html`.

---
'@ecopages/core': patch
---

The `Missing Html template` error no longer suggests `src/includes/html.mdx`, which builds empty pages. In an app with MDX only, it suggests `src/includes/html.html`, or an Integration with JSX templates.

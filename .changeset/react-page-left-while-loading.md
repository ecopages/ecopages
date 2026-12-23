---
'@ecopages/react': patch
---

A React Page whose module loads after the visitor has moved to another page no longer replaces that page, nor reloads it in `ecopages dev` when the dev server refuses the module. Leaving a page before its React Page or islands hydrate no longer logs a hydration error for each of them.

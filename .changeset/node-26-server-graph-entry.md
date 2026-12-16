---
'@ecopages/core': patch
---

`ecopages build`, `ecopages dev` and `ecopages preview` run on Node 26. They failed with `ERR_MODULE_NOT_FOUND` for `@ecopages/core`, imported from a file of the server graph in the OS temporary folder, because Node 26 resolves the main module before the CLI's preload links its folder to the graph.

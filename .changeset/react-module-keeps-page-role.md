---
'@ecopages/core': patch
'@ecopages/react': patch
---

In `ecopages dev`, saving a React MDX Page updates the page in place. Before, the first save after its assets were processed could reload it.

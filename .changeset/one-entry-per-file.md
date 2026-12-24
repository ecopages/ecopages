---
'@ecopages/core': patch
---

Build each browser file once in production. A React island that two Pages show beside different islands was built as two entries, which left a file in `dist/client/assets` that only re-exports the other and that no Page needs.

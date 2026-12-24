---
'@ecopages/core': patch
---

Build each browser file once in production. A React island that two Pages show beside different islands was built as two entries, which left a file in `dist/client/assets` that only re-exports the other and that no Page needs.

A CSS Module that a script imports must now have its stylesheet on every Page that loads the script, whichever way each Page declares it. Before, only the last of several differing declarations was checked, so a build that passed can now fail with an error that names the stylesheet to declare.

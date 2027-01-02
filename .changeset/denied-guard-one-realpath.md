---
'@ecopages/core': patch
---

A browser build checks each module for denied files with one real-path lookup instead of two, and checks the disk for the module's file only when its id holds a `?` or `#`.

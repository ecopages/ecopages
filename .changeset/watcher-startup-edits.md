---
'@ecopages/core': patch
---

`ecopages dev` no longer misses an edit saved while its file watcher starts. On macOS, a change to a file the config imports, saved in the first moments after dev read it, kept the old config until the next save; the watcher now reports every file its startup index finds modified since the dev process started.

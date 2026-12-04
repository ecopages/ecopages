---
'@ecopages/file-system': patch
---

`fileSystem.watch` takes `modifiedSince`: each existing file modified at or after that time is reported as a `change` once the watch has indexed it, before `ready` resolves, so an edit made before the watch read the file is not lost.

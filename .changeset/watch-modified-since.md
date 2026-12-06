---
'@ecopages/file-system': patch
---

`fileSystem.watch` takes `modifiedSince`: each existing file the watch's initial index finds modified at or after that time is reported as a `change` before `ready` resolves, so an edit made before the watch read the file is not lost. Paths a later `add()` indexes are not reported.

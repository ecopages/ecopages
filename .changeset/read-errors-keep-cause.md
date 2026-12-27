---
'@ecopages/file-system': patch
---

`fileSystem.readFile()` and `fileSystem.hash()` throw an error with Node's error as its `cause`, as the other methods that read a file do, so `error.cause.code` tells a missing file from one that cannot be read.

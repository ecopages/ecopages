---
'@ecopages/file-system': minor
---

`fileSystem.moveDirectory(source, destination)` moves a directory to a path that holds nothing. It fails with `EEXIST` when anything is there, an empty directory or a link that leads nowhere included. A custom `FileSystem` passed to `installFileSystem` or `createRecordingFileSystem` needs the new method.

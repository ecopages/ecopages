---
'@ecopages/file-system': patch
---

Add `fileSystem.linkDirectory(target, linkPath)`, which links a directory to another: a junction on Windows, which needs no privilege, and a symbolic link elsewhere. It fails when `linkPath` exists. A custom `FileSystem` passed to `installFileSystem` must now implement it.

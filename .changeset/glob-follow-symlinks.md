---
'@ecopages/file-system': patch
---

`fileSystem.glob` takes `followSymlinks`: it enters linked folders and names each file by its path through the link, and fails on a link back to a folder it is already inside, naming the link. Given a function instead of `true`, it also calls it with each link it follows and the link's real path, an empty folder included. Without it, a glob still does not enter a linked folder, as Node's `fs.glob` does not.

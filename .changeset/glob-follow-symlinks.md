---
'@ecopages/file-system': patch
---

`fileSystem.glob` takes `followSymlinks`: it enters linked folders and names each file by its path through the link, and fails on a link back to a folder it is already inside, naming the link. Without it, a glob still does not enter a linked folder, as Node's `fs.glob` does not.

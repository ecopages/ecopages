---
'@ecopages/core': patch
---

Fix a standalone `ecopages start` not finding a node-module script of a workspace TypeScript package, such as the hydrator an Integration declares: the script is now keyed by the source file the build compiled, as other package files are.

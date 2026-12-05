---
'@ecopages/core': patch
'@ecopages/react': patch
---

Fix `ecopages start` of a build moved to a folder at another depth when the app links a workspace package outside its root. The build named such files by a path that climbed out of the app root, so after the move it no longer found the scripts, server modules and components it had recorded. It now names a file outside the app root by its package (`package:<name>@<version>/<path>`), and fails with a message naming any file that is outside the root and outside every package with a name. Server output names such a module by its package too, in its file name and its sourcemap, so a stack trace reads `package:<name>@<version>/<path>`, and it no longer carries `// <module id>` comments. Builds made before this change fail `ecopages start` and ask you to run `ecopages build` again.

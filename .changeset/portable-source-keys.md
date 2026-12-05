---
'@ecopages/core': patch
'@ecopages/react': patch
---

Fix `ecopages start` of a build moved to a folder at another depth when the app links a workspace package outside its root. The build named such files by a path that climbed out of the app root, so after the move it no longer found the scripts, server modules and components it had recorded. It now names a file outside the app root by its package (`package:<name>@<version>/<path>`), and `ecopages build` and `ecopages dev` both fail with a message naming any file that is outside the root and outside every package with a name, including a folder linked into the app from elsewhere, where dev used to accept it. A package a deploy copied into `node_modules` inside the root is named by its package too. Server output names such a module by its package too, in its file name and its sourcemap, so a stack trace reads `package:<name>@<version>/<path>`, and it no longer carries `// <module id>` comments. Builds made before this change fail `ecopages start` and ask you to run `ecopages build` again.

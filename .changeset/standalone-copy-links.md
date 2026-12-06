---
'@ecopages/core': patch
---

Copy symbolic links into the standalone `dist/server/node_modules/` only when they lead inside their package. A link to a missing file, or back to a folder it sits in, is now left behind instead of failing or never finishing the build. A link out of an installed package is left behind too. A link out of a workspace, `link:` or `file:` package fails the build and names the link, so a file such as the repository's `.env` never reaches `dist/`. In those packages, a link to a dotfile or a dot-folder is left behind, as the dotfile itself is.

A workspace package whose `main` or `module` names a TypeScript file without a leading `./`, such as `"main": "src/index.ts"`, now points at the compiled `.js` in its copy, so the standalone start finds it.

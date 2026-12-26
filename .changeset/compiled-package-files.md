---
'@ecopages/core': patch
---

An installed package that the build compiles into the server, such as one that imports its own CSS, can read the files beside its code again, by `import.meta.url`, `import.meta.dirname` or `__dirname`. The built server looked for them in `dist/server`.

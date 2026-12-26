---
'@ecopages/core': patch
---

In a built app, an installed package that the build compiles into the server, such as one published as TypeScript, can read the files beside its code by `import.meta.url`, `import.meta.dirname` or `__dirname`. The server looked for them in `dist/server`.

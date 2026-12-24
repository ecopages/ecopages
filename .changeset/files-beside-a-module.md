---
'@ecopages/core': minor
---

A production build copies the file a server module names with a literal `new URL('./file', import.meta.url)` into `dist/server/`, so the URL works in production as it does in development. Before, it pointed beside the built module, where the file was missing, unless `serverFiles` listed it.

Folders, files outside the workspace and files that may hold a secret, such as `.env`, are not copied. The build now warns, with the module and line, when a path joined to `import.meta.dirname` or a URL with a computed part names something the built server will not find.

---
'@ecopages/core': minor
---

A production build copies the file a server module names with a literal `new URL('./file', import.meta.url)` into `dist/server/`, so the URL works in production as it does in development. Before, it pointed beside the built module, where the file was missing, unless `serverFiles` listed it. Use the copy for reading only, since each build replaces it.

Folders, files outside the workspace, TypeScript and JSX files, and the files the development server refuses to serve (`.env`, `.env.*`, `.npmrc`, `.yarnrc.yml`, keys and certificates by extension, and `.git`) are not copied; list one in `serverFiles` when the server needs it. The build now warns, with the module and line, about these and when a path built from `import.meta.dirname` or `import.meta.filename`, or a URL with a computed part, names something the built server will not find.

The development server and the build now also refuse a file that such a name only links to, for example a `.env` that is a link to `env/production`. Before, the development server judged such a link by its target's name alone.

---
'@ecopages/core': minor
---

A production build copies the file a server module names with a literal `new URL('./file', import.meta.url)` into `dist/server/`, so the URL works in production as it does in development. Before, it pointed beside the built module, where the file was missing, unless `serverFiles` listed it. Use the copy for reading only, since each build replaces it. A URL of a local database copies the data of the machine that builds into `dist/server/`, and with it into the deploy: keep a file the server writes to outside `dist/`, at an absolute path from an environment variable. A URL of a file that `serverFiles` lists leads to that copy, whatever folder the URL names.

Folders, sockets and pipes, files outside the workspace, TypeScript and JSX files, and the files the development server refuses to serve (`.env`, `.env.*`, `.npmrc`, `.yarnrc.yml`, keys and certificates by extension, and `.git`) are not copied; list a file in `serverFiles` when the server needs it. The build now warns, with the module and line, about these, about a file it cannot read, and when a path built from `import.meta.dirname` or `import.meta.filename`, or a URL with a computed part, names something the built server will not find.

`serverFiles` copies the file a link leads to. Before, it copied the link, which led out of `dist/`.

The development server and the build refuse a path that reaches a file through a link with such a name, for example a `.env` that is a link to `env/production`. Before, the development server judged a link by its target's name alone.

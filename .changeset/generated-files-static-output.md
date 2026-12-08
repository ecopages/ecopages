---
'@ecopages/core': minor
---

Add Generated Files: `src/pages/<name>.<ext>.file.ts` exporting `eco.file({ paths?, content })` writes `<name>.<ext>` at build, and never makes the build bundle a server. Endpoints no longer export `paths`: an endpoint that does fails with a message pointing to `.file.ts`, so move its `GET` body into `content`.

Also:

- `build.output: 'static'` fails a build that needs a server, listing the routes that do.
- A Dynamic, revalidating or middleware `app.static()` view now makes the build bundle a server, as such a Page does.
- The warning about packages outside the app folder now appears only for a `build.standalone: false` server bundle, never for a static-only build, a standalone bundle or `ecopages preview`.
- A Markdown twin answers content negotiation only for a path it wrote, so an unlisted Page keeps its HTML.
- Static serving decodes a request path one segment at a time, so `/a%2Fb.html` no longer serves `a/b.html`.

---
'@ecopages/core': patch
---

The build now rejects a build-only package that a View Reference reaches, such as a view outside the Pages directory that `app.ts` passes to `ctx.render()`, as it rejects one a Filesystem Page reaches, naming the view.

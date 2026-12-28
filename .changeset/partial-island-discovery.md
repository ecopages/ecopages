---
'@ecopages/core': minor
'@ecopages/react': minor
'@ecopages/solid': minor
---

Build browser modules, integration bootstraps, and CSS for declared `eco.component({ island })` components reachable from `app.ts` or Endpoint files (`pages/**/*.api.*`), and stamp them as Island Hosts in `ctx.renderPartial()`.

Rendering a declared `island` component in production without a built browser module now throws an error naming the component file instead of silently falling back to static HTML. Non-island `eco.component()` modules imported only by server code are not pulled into the browser build.

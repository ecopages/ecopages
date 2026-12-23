---
'@ecopages/solid': minor
'@ecopages/core': patch
---

Add `@ecopages/solid`, an Integration for Solid 2. Register `solidPlugin()` and write Pages, Layouts and Components in `.tsx` files; in an app with another JSX Integration, give Solid its own extension, such as `extensions: ['.solid.tsx']`. Pages render on the server and hydrate in place in the browser. A Page with `stream: true` sends the fallback of each `<Loading>` first, then its content. It supports `solid-js` and `@solidjs/web` 2.0.

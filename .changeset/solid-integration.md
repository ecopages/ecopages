---
'@ecopages/solid': minor
'@ecopages/core': patch
---

Add `@ecopages/solid`, an Integration for Solid 2. Register `solidPlugin()` and write Pages, Layouts and Components in `.tsx` files; in an app with another JSX Integration, give Solid its own extension, such as `extensions: ['.solid.tsx']`. Pages render on the server and hydrate in place in the browser. A Page with `stream: true` sends the fallback of each `<Loading>` first, then its content. A Solid Component works as an island on Pages of other Integrations, and `EcoEmbed` from `@ecopages/solid/eco-embed` renders their Components in a Solid file. In development, an edit to a component appears in the running page. It supports `solid-js` and `@solidjs/web` 2.0.

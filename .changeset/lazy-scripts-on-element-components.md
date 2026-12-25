---
'@ecopages/core': patch
'@ecopages/react': patch
'@ecopages/solid': patch
'@ecopages/lit': patch
'@ecopages/ecopages-jsx': patch
---

A `lazy` script works on React and Solid Components, Layouts and Pages, whose content became `[object Object]` or failed the build, and on every Lit template.

- A lazy script with `on:visible` never loaded when its trigger was on the host of a React or Solid Island. The trigger is now on the element of the Component.
- The trigger of a Page is on the Page, no longer also on its outer Layout.
- A Component with a lazy script that renders only text, or a `<Suspense>` as its root on a Page with `stream: true`, fails with an error that names its file: put an element around the content. One that renders nothing stays empty.
- After a client navigation with `@ecopages/react-router`, the lazy scripts of the React Components on the new Page do not load. `ecopages dev` now names them in the browser console.
- Integrations have a new optional renderer hook, `wrapContent(content, { tag, attributes })`, which returns what a Component rendered inside that element.

---
'@ecopages/core': minor
'@ecopages/react': patch
'@ecopages/lit': patch
'@ecopages/ecopages-jsx': patch
---

A `lazy` script works on React and Solid Components, Layouts and Pages, whose content became `[object Object]` or failed the build, and on every Lit template. It keeps working on a `.lit.tsx` Component whose JSX returns a string of markup that starts with an element.

- A lazy script with `on:visible` never loaded when its trigger was on the host of a React or Solid Island. The trigger is now on the element of the Component.
- The trigger of a Page is on the Page, no longer also on its outer Layout.
- A Component with a lazy script that renders only text keeps its text, and the server warns once with its file: its lazy scripts do not load without an element. The same holds for a Lit Component that returns a Component of another Integration by itself, outside a template.
- A Component with a lazy script and a `<Suspense>` as its root fails on a Page with `stream: true`, with an error that names its file: put an element around it.
- A React Html template with a lazy script that renders `<html>` through another component fails, with an error that names its file. Return `<html>` from the template itself.
- The trigger is never on a `<style>`, `<script>`, `<link>`, `<meta>` or `<template>`, but on the first element after it. An empty `<template>` with an attribute, such as an `id`, still fails as the first element, since frameworks leave one where content is still to come.
- After a client navigation with `@ecopages/react-router`, the lazy scripts of the React Components on the new Page do not load, except of those the code of a server component renders. `ecopages dev` now names them in the browser console.
- Integrations have a new optional renderer hook, `wrapContent(content, { tag, attributes })`, which returns what a Component rendered inside that element. It returns `content` itself when no wrapper works for it, as for text, and the server then warns that the lazy scripts need an element.

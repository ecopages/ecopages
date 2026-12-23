---
'@ecopages/ecopages-jsx': minor
---

Components can be async, and `<Loading>` from `@ecopages/jsx` marks content that can arrive late, with a `fallback` and an optional `error` view. A Page with `stream: true` sends each fallback first and its content when it is ready; every other render waits for the content.

A render now has a limit of 10 seconds, also in `ecopages build`. After it, an async component outside a `<Loading>` fails the render, and a `<Loading>` that is not ready counts as failed.

An async component or `<Loading>` passed as children to a component of another Integration throws an error that names that component.

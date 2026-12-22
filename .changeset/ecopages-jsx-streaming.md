---
'@ecopages/ecopages-jsx': minor
---

Components can be async, and `<Loading>` from `@ecopages/jsx` works. A Page with `stream: true` sends each fallback first and its content when it is ready; every other render waits for the content.

A render has 10 seconds, also in `ecopages build`: an async component outside a `<Loading>` that takes longer now fails.

An async component or `<Loading>` passed as children to a component of another Integration throws an error that names that component.

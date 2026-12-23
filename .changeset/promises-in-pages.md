---
'@ecopages/core': minor
'@ecopages/lit': minor
'@ecopages/kitajs': minor
'@ecopages/mdx': minor
---

A page no longer shows `[object Promise]`:

- A promise in the `html` template of a Lit Page or component is awaited and its content is shown, also in an attribute, a list or a directive. An element still receives a promise passed to its property.
- A promise in the template of a `LitElement` is an error that names the element, because Lit cannot show it in the browser either. Pass the loaded data as a property, or use `until(promise, placeholder)`.
- An async component passed as `children` to a component of another Integration is awaited in KitaJS and in standalone MDX. `AutoSuspense` around it is no longer required.

For a custom Integration, the `normalizeForeignChildProps` hook may return a promise, and `awaitForeignChildren` from `@ecopages/core/integration` is a ready hook that waits for async children.

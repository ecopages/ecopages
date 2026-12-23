---
'@ecopages/core': minor
'@ecopages/lit': minor
'@ecopages/kitajs': minor
'@ecopages/mdx': minor
---

A page no longer shows `[object Promise]`:

- A promise in the `html` template of a Lit Page or component is awaited and its content is shown, also in an attribute, a list or a directive. An element still receives a promise passed to its property.
- A promise in the template of a `LitElement` is an error that names the element, because Lit cannot show it in the browser either. Pass the loaded data as a property, or use `until(promise, placeholder)`.
- A promise passed as `children` to a component of another Integration is awaited in Lit, and an async component in KitaJS and standalone MDX. `AutoSuspense` around it is no longer required.

Several children passed from standalone MDX to a component of another Integration now arrive as markup. Before, they failed the render or showed as text.

For a custom Integration, the `normalizeForeignChildProps` hook may return a promise, and `awaitForeignChildren` from `@ecopages/core/integration` is a ready hook that waits for async children. `ForeignChildRuntime` has one method, `interceptForeignChild`, which is now required and may return its result at once. `interceptForeignChildSync` is removed: return the same result from `interceptForeignChild`.

---
'@ecopages/core': minor
'@ecopages/react': minor
---

An export that needs a Node built-in or a `.server` module is no longer `undefined` without a word when browser code uses it. A production build fails and names the export and its module, also when the import goes through a path alias. In development, calling it throws an error that says it is server-only. A server-only `import()` or `require()` counts like a static import.

`export type * from './user.server'` and `export { type User } from './user.server'` no longer fail the browser build.

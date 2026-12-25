---
'@ecopages/core': patch
'@ecopages/react': patch
---

Let a renderer put any value in the tree in place of a Component of another Integration: the `value` of a `resolved` `ForeignChildInterceptionResult` is now `unknown` instead of `string`. Code that reads it as text has to check its type. The Foreign Boundary rewrite writes plain export names in its imports where it wrote quoted ones, since Solid's compiler reprints quoted ones as invalid code. A production start leaves `@solidjs/compiler` out, as it does other build tools. In development, an edit to a module that a hydrated Page of another Integration shows only as static HTML now reloads the page. A custom HMR strategy that sends `update` events can say which Pages they reach with `updatesPage(filePath, pageFile)`; the default is every page. `findVersionedUrl` in `@ecopages/core/dev-client` gives the URL the document preloads a module at, so an Integration's development bootstrap can import the instance that other modules use. `findLostInJson` in `@ecopages/core/integration` names the first prop that JSON would drop or change on its way to the browser.

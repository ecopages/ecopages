---
'@ecopages/react': patch
'@ecopages/core': patch
---

In `ecopages dev`, a React vendor bundle now reads inlined `fs.readFileSync` files through the dev server's access policy, as a project module does. A linked workspace package that inlines a denied file, such as `.env`, fails the vendor build, naming the module and the file, instead of serving its contents to the browser. `getVendorBundlePlugins` receives the dev server's `DevTransformFileAccess`.

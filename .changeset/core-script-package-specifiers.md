---
'@ecopages/core': minor
---

`dependencies.scripts` accepts a package specifier as `src`: `{ src: '@acme/ui/elements', ssr: true }`, `'@acme/ui/client'` or a lazy entry. A `src` that does not start with `./`, `../` or `/` names a package, resolved from the declaring file as an import there is, through the package `exports`, so an app no longer needs a one-line script file that only imports a package entry. `ssr: true` and `lazy` work as for a path. A specifier no installed package provides fails `ecopages build` and shows in `ecopages dev` until fixed, naming the specifier and the declaring file.

A script file beside its declaration must now start with `./`: `'x.script.ts'` is the package `x.script.ts`, not a sibling file.

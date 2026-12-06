---
'@ecopages/codemod': minor
---

`migrate-core-entrypoints` drops the argument of `getEcoNavigationRuntime(window)`, which takes none now, and reports an import of the removed `@ecopages/core/dev-toolbar/build-error-contract` subpath, with `subscribeToBuildErrors()` as its replacement, instead of pointing it at `@ecopages/core/client`, which does not export its symbols.

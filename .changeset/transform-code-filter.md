---
'@ecopages/core': minor
'@ecopages/solid': patch
---

A build plugin's `transform` takes a `code` option: a string or `RegExp` the module's source must contain. The bundler tests it before calling into JavaScript, so a module without it never reaches the callback. `EcoBuildTransformFilter` is exported from `@ecopages/core/integration/build` and `@ecopages/core/processor`.

Solid's `lazy` plugins now run only for modules whose source contains `lazy`.

---
'@ecopages/ecopages-jsx': minor
'@ecopages/docs-kit': minor
'@ecopages/image-processor': minor
'@ecopages/dev-toolbar': patch
---

Require `@ecopages/radiant`, `@ecopages/jsx` and `@ecopages/signals` 0.18. Radiant 0.18 writes `this.$` bindings to the DOM in the host's update cycle instead of on every write, so a burst of writes costs one DOM write. Code that reads the DOM right after writing a bound value must first `await host.updateComplete`. Code that writes a node a binding owns, such as its text or an aria attribute, must pass the value through the binding instead, or the binding overwrites it.

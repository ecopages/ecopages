---
'@ecopages/ecopages-jsx': minor
'@ecopages/image-processor': minor
'@ecopages/docs-kit': minor
'@ecopages/dev-toolbar': minor
---

Breaking, acceptable before 1.0: `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` 0.16 are required, and `@ecopages/radiant-ui` 0.9 with docs-kit. When you upgrade from an app on 0.15, move those packages, and `@ecopages/radiant-themes` to 0.9, in the same install as the Ecopages packages, and check Radiant's 0.16 release notes: an `on:*` handler now listens on its own element.

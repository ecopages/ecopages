---
'@ecopages/ecopages-jsx': minor
'@ecopages/image-processor': minor
'@ecopages/docs-kit': minor
'@ecopages/dev-toolbar': minor
---

Breaking, acceptable before 1.0: `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` 0.16 are required, and `@ecopages/radiant-ui` 0.9 with docs-kit. Upgrade them, `@ecopages/radiant-themes` (0.9) and the Ecopages packages in one install (with npm, delete `node_modules` and `package-lock.json` first), and check Radiant's 0.16 release notes: an `on:*` handler now listens on its own element.

---
'@ecopages/ecopages-jsx': patch
'@ecopages/image-processor': patch
'@ecopages/docs-kit': patch
'@ecopages/dev-toolbar': patch
---

Accept `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` 0.16 and `@ecopages/radiant-ui` 0.9, and keep accepting 0.15 and radiant-ui 0.8.7. Upgrade jsx, radiant and radiant-ui together: jsx or radiant 0.16 with radiant-ui 0.8 is not supported. An app that stays on 0.15 must list both `@ecopages/jsx` and `@ecopages/radiant` at `^0.15.2` in its own `package.json`: without the radiant entry, npm fails with `ERESOLVE` and a fresh pnpm install picks radiant 0.16.

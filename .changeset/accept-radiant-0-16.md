---
'@ecopages/ecopages-jsx': patch
'@ecopages/image-processor': patch
'@ecopages/docs-kit': patch
'@ecopages/dev-toolbar': patch
---

Accept `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` 0.16 and `@ecopages/radiant-ui` 0.9. The JSX integration, the image processor and the docs kit still accept the 0.15 and 0.8.7 lines; upgrade those Radiant packages together. The dev toolbar now depends on 0.16, so an app that stays on 0.15 installs a second copy for it.

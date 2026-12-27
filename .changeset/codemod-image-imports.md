---
'@ecopages/codemod': minor
---

Add `migrate-image-imports`, which turns `ecopages:images` names into imports of the image files, and updates `EcoImage`, front matter and the options of `imageProcessorPlugin()` or `new ImageProcessorPlugin()`. What it cannot carry over, it reports.

It reads `.mts`, `.cts`, `.mjs`, `.cjs` and Markdown files too, and migrates `eco.config` only once no module of the app imports `ecopages:images`.

---
'@ecopages/core': minor
---

An Integration can add code to the server. For Integration authors:

- `routes(context)` on the serve half returns routes the Integration answers itself. They come after the app's own and run through the same pipeline, cross-site policy included.
- `listProductionServerModuleEntries()` on the Integration plugin names source files the production server graph needs besides the app's routes, as a Processor already can.
- `browserBuilt(outputs)` on the Integration plugin runs once in a production build, when the browser scripts are written and before any Page renders.

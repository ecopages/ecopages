---
'@ecopages/core': minor
---

An Integration can add code to the server. For Integration authors:

- `routes(context)` on the serve half returns routes the Integration answers itself. They run through the pipeline of the app's own, cross-site policy included, after the Integration is set up. The most specific path wins, and the app's route wins a tie. Both come before Pages, `app.static()` views and endpoint files.
- `listProductionServerModuleEntries()` on the Integration plugin names source files the production server graph needs besides the app's routes, as a Processor already can.
- `browserBuilt(outputs)` on the Integration plugin runs once in a production build, when the browser scripts are written and before any Page renders. The build waits for it and fails when it does.
- `listServerRequirements(app)` on the Integration plugin names what the app declares that only such a route can answer. An app needs a server for an Integration's route only when the list is not empty.

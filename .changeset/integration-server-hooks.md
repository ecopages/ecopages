---
'@ecopages/core': minor
---

An Integration can add code to the server. For Integration authors:

- `routes(context)` on the serve half returns routes the Integration answers itself. They run through the pipeline of the app's own, cross-site policy included, after the Integration is set up. They come before Pages, `app.static()` views and endpoint files. An app route with the same method and path answers in their place, with a warning, as does one with a literal path that a param of the route would take, and two Integrations with one method and path are an error. Start the path with a literal segment of your own, such as `/_orders/:id` or `/_orders/*`, so an app route that starts with a param does not come before it.
- `listProductionServerModuleEntries()` on the Integration plugin names source files the production server graph needs besides the app's routes, as a Processor already can.
- `browserBuilt(outputs)` on the Integration plugin runs once in a production build, when the browser scripts are written and before any Page renders. The build waits for it and fails when it does.
- `listServerRequirements(app)` on the Integration plugin names what the app declares that only such a route can answer. An app needs a server for an Integration's route only when the list is not empty.

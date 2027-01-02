---
'@ecopages/core': patch
---

A view that throws inside `ctx.renderPartial()` or `ctx.renderPartialData()` now raises a `PartialRenderError`, a subclass of `PageRenderError`, with what the view threw as its `cause`. An `HttpError` or a `Response` the view throws passes through as it is. Without an `app.onError` handler, the Endpoint answers it with a small HTML error fragment instead of a plain-text `Internal Server Error`; the fragment names the error in development only. For any response without a 2xx status, `applyPartial()` now rejects with a `PartialResponseError` from `@ecopages/core/client`, which carries the status and, for HTML, the parsed fragment. `PageRenderError` and `PartialRenderError` are exported from `@ecopages/core/errors`.

---
'@ecopages/core': minor
'@ecopages/react': minor
'@ecopages/kitajs': minor
---

`request.signal` aborts when the client closes the connection before the response was sent in full, on Node and Bun. Route handlers, endpoint files, middleware and the `props` hook of a Dynamic Page can pass it to `fetch` or a query, so the work stops with the visitor. An error the abort caused is not logged and does not reach `app.onError`.

A render stops too, also before its first bytes and for a Dynamic Page that does not stream. `ctx.render()` and `ctx.renderPartial()` then reject when the view was still waiting for content, so put work that must happen either way before them. A render whose result is cached always finishes.

An Integration that waits by its own rules reads the new `RenderDelivery.clientSignal`, which aborts only when the client leaves.

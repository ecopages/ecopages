---
'@ecopages/core': minor
'@ecopages/react': minor
'@ecopages/kitajs': minor
---

`request.signal` aborts when the client closes the connection before the response was sent in full, on Node and Bun. Route handlers, endpoint files, middleware and the `props` hook of a Dynamic Page can pass it to `fetch` or a query, so the work stops with the visitor. An error the abort caused is not logged and does not reach `app.onError`.

A React, KitaJS or Ecopages JSX render stops waiting too, also before its first bytes and for a Dynamic Page that does not stream. `ctx.render()` and `ctx.renderPartial()` can then reject once the client has left, so put work that must happen either way before them. An async Lit component runs to its end; pass `request.signal` to its queries to stop them. A render whose result is cached always finishes.

A response body that fails with a code such as `ECONNRESET` while the client is still connected is now logged.

An Integration that waits by its own rules reads the new `RenderDelivery.clientSignal`, which aborts only when the client leaves.

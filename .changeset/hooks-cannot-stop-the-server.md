---
'@ecopages/core': patch
---

On Bun, a handler that returns `Response.error()` no longer stops the server; it gets HTTP 500, as on Node. In development, an error that a Processor's watch `onError` throws is logged instead of ending the dev server.

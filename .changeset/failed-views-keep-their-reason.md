---
'@ecopages/core': minor
---

A view that fails in `ctx.render()` answers with your 500 page, and the reason is logged. The visitor got the message of the error as JSON, in production too, and nothing was logged. `app.onError` gets the failure as an error that is no `HttpError`, so a handler that sends `error.toJSON()` no longer passes the message on.

If you wrote an Integration on `IntegrationRenderer`: `createRenderError()` is gone. Throw the error itself, and `render()` adds the prefix and keeps your error as the `cause`.

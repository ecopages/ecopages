---
'@ecopages/core': patch
---

A view that fails in `ctx.render()` answers with your 500 page, and the reason is logged. The visitor got the message of the error as JSON, in production too, such as the address of a database that did not answer, and nothing was logged. `app.onError` gets the failure as an error that is no `HttpError`, so a handler that sends `error.toJSON()` no longer passes the message on.

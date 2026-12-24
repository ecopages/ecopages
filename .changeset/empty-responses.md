---
'@ecopages/core': minor
---

`ctx.response.empty()` answers without a body and keeps the headers you set. It sends 204 unless you set another status, so `ctx.response.empty()` replaces `new Response(null, { status: 204 })`, and `ctx.response.status(304).headers({ ETag: etag }).empty()` answers a 304.

`json()`, `text()`, `html()` and `error()` now throw an error that names `empty()` when the status is 204, 205 or 304, which allow no body. On Node they threw `Invalid response status code 204` before.

`ctx.response.status(200).redirect(url)` and `.status(200).error(data)` now send the 200 you set. Before, they sent 302 and 500.

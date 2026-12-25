---
'@ecopages/core': patch
---

On Bun, an `app.websocket()` route whose `context()` waits, for a database or a session lookup, opens its connections, and a client that was slow for a while receives the rest of its messages.

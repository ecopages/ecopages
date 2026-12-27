---
'@ecopages/core': minor
---

A WebSocket message from a client is limited to 1 MiB; before, the limit was 100 MiB. A larger one closes the connection with code 1009, which `onClose` receives, and the server logs a warning, once for each route. For a route that takes larger messages, set `maxMessageSize` on it, a whole number of bytes up to 536870888: `app.websocket('/upload', { maxMessageSize: 32 * 1024 * 1024, onMessage })`.

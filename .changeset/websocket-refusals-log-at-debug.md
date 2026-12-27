---
'@ecopages/core': patch
---

An `HttpError` below 500 thrown by a WebSocket route's `context()`, and an invalid WebSocket frame, are logged at debug level.

---
'@ecopages/core': minor
---

A WebSocket client may send messages of up to 1 MiB; a larger one closes the connection with code 1009, which `onClose` is told too, and the server logs a warning, once for each route. Before, the limit was 100 MiB. Set `maxWebSocketMessageSize` in `eco.config.ts`, or `maxMessageSize` on a route, if your app receives messages over 1 MiB.

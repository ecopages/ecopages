---
'@ecopages/core': patch
---

Disconnect a WebSocket client that does not read: once more than 16 MiB wait to be sent to it, the next message ends the connection and `onClose` runs with code 1006. The server logs a warning, once for each route. Send large data with `sendStream()`, which waits for the client.

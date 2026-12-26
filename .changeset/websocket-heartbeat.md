---
'@ecopages/core': patch
---

The server pings each WebSocket connection every 30 seconds and ends one that has not answered by the next ping, so `onClose` also runs for a client that vanished.

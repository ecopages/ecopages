---
'@ecopages/core': patch
---

The server pings each WebSocket connection every 30 seconds and ends one that is silent: it has not answered by the next ping and has sent nothing since, so `onClose` also runs for a client that vanished. A slow connection that is still sending or receiving is kept.

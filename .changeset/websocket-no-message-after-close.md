---
'@ecopages/core': patch
---

After a WebSocket handler calls `socket.close()`, no further message reaches `onMessage`.

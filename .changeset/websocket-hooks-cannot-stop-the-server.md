---
'@ecopages/core': patch
---

Fix WebSocket handling that let one client make the server stop or run out of memory. Apps with an `app.websocket()` route should upgrade.

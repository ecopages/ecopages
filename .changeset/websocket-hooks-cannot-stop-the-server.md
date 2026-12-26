---
'@ecopages/core': patch
---

Fix WebSocket handling that let one client make the server stop, or hold ever more of its memory by not reading what was sent to it. Apps with an `app.websocket()` route should upgrade.

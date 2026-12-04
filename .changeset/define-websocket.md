---
'@ecopages/core': minor
---

Add `defineWebSocket()` to define a WebSocket route in its own file and register it with `app.websocket(definition)`. `app.websocket()` and `defineWebSocket()` now type `params` from the route pattern's `:name` segments and `socket.context` from what `context()` returns. Calls that passed type arguments, such as `app.websocket<Context, { roomId: string }>(path, handler)`, no longer compile: remove the type arguments, since both types are inferred now.

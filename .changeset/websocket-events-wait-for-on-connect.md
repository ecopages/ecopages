---
'@ecopages/core': patch
---

WebSocket messages keep their order, and an async `onConnect` loses none:

- Messages a client sends while an async `onConnect` runs are passed to `onMessage` afterwards. A client that sends more than 1000 messages in that time, or more bytes than 1 MiB or the route's message limit, whichever is larger, is closed with code 1008. A route without `onMessage` ignores them.
- `onClose` runs for every connection whose `onConnect` succeeded, also when the client left while it ran.
- Messages sent after a `Blob`, and `close()`, wait until the `Blob` is sent.
- `sendStream()` reads the stream as fast as the client receives it, instead of holding all of it in memory. When the client leaves, the stream is cancelled and the promise resolves.

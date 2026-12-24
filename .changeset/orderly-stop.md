---
'@ecopages/core': minor
---

The server of a build stops in order on `SIGTERM` and `SIGINT`. It takes no new connections, lets open requests finish for up to 6 seconds, runs the new `app.onStop()` callbacks, tears the Integrations down and exits with code 0, all within 9 seconds. Before, the signal cut every open response off.

```ts
const app = await createApp();
app.onStop(() => database.close());
await app.start();
```

**If your app listens for `SIGTERM` or `SIGINT` itself**, the server no longer waits for that listener before it ends the process. Move the work into `app.onStop()`, or pass `createApp({ stopSignals: false })` to keep handling the signals yourself. This holds for a program that imports `dist/server/app.mjs` too.

The callbacks also run for `app.stop()` and before `ecopages dev` restarts the server. `app.stop(false)` now waits at most 6 seconds for open requests, where it waited for every connection to end, and `app.stop()` rejects when the stop takes longer than 9 seconds.

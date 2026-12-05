---
'@ecopages/core': patch
---

Give HTTP responses in flight during a development restart up to one second to flush, so the request that triggers the restart can receive its 503.

Return 503 from `app.fetch()` when a development restart begins while the request waits for the app to become ready.

Return 503 when a development restart interrupts an `ssr: true` script preload, and keep the interruption out of the script failure overlay.

Keep the config loaded by `ecopages dev` available when `createApp({ appConfig })` rejects a different config, so the app can retry with `createApp()`.

Allow programmatic hosts to pass their own command-line flags when they call `createApp()`.

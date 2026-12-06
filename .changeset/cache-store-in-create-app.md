---
'@ecopages/core': minor
---

A custom page cache store is now passed to `createApp()` in `app.ts`, not set in the config. `CacheConfig` loses `store`; `defaultStrategy`, `enabled` and `maxEntries` stay in `defineConfig({ cache })`, and `maxEntries` applies only to the built-in memory store. A store is an object the server creates when it starts, so it belongs to the running app, not to the config only the build reads. The `CacheStore`, `CacheEntry` and `CacheStats` types are now exported from `@ecopages/core`.

Before:

```ts
// eco.config.ts
defineConfig({ cache: { store: new RedisCacheStore(redis) } });
```

After:

```ts
// app.ts
const app = await createApp({ cache: { store: new RedisCacheStore(redis) } });
```

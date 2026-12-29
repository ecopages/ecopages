---
'@ecopages/react': minor
'@ecopages/core': minor
---

React Pages hydrate and navigate in the browser without any setup. The client router is now part of `@ecopages/react`, and `@ecopages/react-router` is no longer published.

To upgrade, remove `@ecopages/react-router` from your dependencies, and in `eco.config.ts` remove its import and `router: ecoRouter()`:

```ts
reactPlugin();
```

- Pass the options you gave `ecoRouter()` to `router`: `reactPlugin({ router: { viewTransitions: false } })`.
- Import `useRouter` from `@ecopages/react/router`.
- If your app hydrates its Pages without a router, replace `explicitGraph: true` with `router: false`. `explicitGraph` is now an error.
- If your React Pages are static, or you use React only for islands, set `hydratePages: false`. This was the default without a router.

A custom React router can no longer be plugged in. `ReactRouterAdapter`, `EcoRouter`, `PageContent` and `PageState` are gone, and so are the entries of `@ecopages/react` that only a router used: `router-adapter`, `layout-compose`, `page-runtime`, `page-hydration`, `page-data-reader` and `serialize-page-data-script`.

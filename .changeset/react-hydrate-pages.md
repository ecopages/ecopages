---
'@ecopages/react': minor
'@ecopages/core': patch
---

`reactPlugin({ explicitGraph })` is now `hydratePages`: rename `explicitGraph: true` to `hydratePages: true`, and remove it if you set a `router`, which hydrates Pages by itself. The old name is an error, and so is `hydratePages: false` with a `router`.

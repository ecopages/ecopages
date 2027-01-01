---
'@ecopages/react': minor
---

**Breaking:** remove the `renderTimeoutMs` option of `reactPlugin()`. To migrate, delete the option: every React render of a route, streamed or not, has the 10-second time limit of Ecopages, which cannot be changed. One limit covers the whole route, React components in a Page of another Integration included, which used to get the full limit each. A finished render that passes it keeps the fallback of each unfinished `<Suspense>` boundary, and fails when content outside every boundary is still waiting, or when its HTML is cached and the browser does not hydrate the boundary.

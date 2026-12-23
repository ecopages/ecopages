---
'@ecopages/core': minor
'@ecopages/react': patch
---

In `ecopages dev`, a Page whose Integration has a `buildIslandClientAssets` hook, such as a React Page, now also loads the islands of other Integrations that have the hook. Before, core called only the hook of the Page's Integration, so an island of a custom Integration on a React Page was never hydrated.

**Breaking:** a `buildIslandClientAssets` hook now returns only `{ processedAssets }`. Core resolves the lazy triggers from the assets of every hook, so the `applyPendingLazyTriggers` option of a renderer hook factory is gone. In a custom Integration, remove `lazyTriggers` from the returned object and the call that made it.

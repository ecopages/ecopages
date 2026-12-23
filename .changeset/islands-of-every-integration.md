---
'@ecopages/core': patch
---

In `ecopages dev`, a Page whose Integration has a `buildIslandClientAssets` hook, such as a React Page, now also loads the islands of other Integrations that have the hook. Before, core called only the hook of the Page's Integration, so an island of a custom Integration on a React Page was never hydrated.

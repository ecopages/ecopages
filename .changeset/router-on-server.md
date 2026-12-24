---
'@ecopages/react-router': patch
'@ecopages/core': patch
---

Rendering `EcoRouter`, and calling `isSamePageHref()` with both hrefs, `decideQueuedNavigationReplay()` or `getEcoNavigationRuntime()` from `@ecopages/core/client`, no longer throws on a server whose DOM, such as Radiant's, defines a `window` without `location` or `addEventListener`.

---
'@ecopages/react-router': patch
'@ecopages/core': patch
---

Rendering `EcoRouter`, and calling `isSamePageHref()`, `decideQueuedNavigationReplay()` or `getEcoNavigationRuntime()` from `@ecopages/core/client`, no longer throws on a server whose DOM, such as Radiant's, defines a `window` without `location` or `addEventListener`.

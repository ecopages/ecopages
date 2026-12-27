---
'@ecopages/core': minor
---

`IS_PRODUCTION_BUILD`, `adoptDocumentNonce` and `applyDocumentNonce` are no longer exported from `@ecopages/core/client`. They were marked internal; what core shares only with the official packages now has its own entry points under `@ecopages/core/internal`, which can change in any release. In your own browser code, read `process.env.NODE_ENV`, and the nonce from the `nonce` property of a script on the page.

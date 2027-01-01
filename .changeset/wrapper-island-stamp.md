---
'@ecopages/core': minor
---

Fix a scripted Component that renders only another Integration's Component, such as a Kita wrapper around a React Island, taking over that Island Host. Its attributes overwrote the inner ones, so React's `useId` did not match the server HTML on hydration. Such a wrapper is no longer an Island Host.

The protected `finalizeIslandComponentRender` method of `IntegrationRenderer` is removed. The `finalizeIslandComponentRender` function exported by `@ecopages/core` is unchanged.

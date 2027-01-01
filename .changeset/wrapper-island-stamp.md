---
'@ecopages/core': minor
---

A scripted Component is an Island Host only when the markup it renders itself has a single root element. One that renders only another Integration's Component, or only the children passed to it, no longer takes over that root. Its attributes overwrote those of a React Island there, so `useId` did not match the server HTML on hydration.

The protected `finalizeIslandComponentRender` method of `IntegrationRenderer` is removed. The `finalizeIslandComponentRender` function exported by `@ecopages/core` is unchanged.

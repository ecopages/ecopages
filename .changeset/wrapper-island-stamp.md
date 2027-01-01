---
'@ecopages/core': minor
---

An element now carries at most one Island Host, and a Component whose own HTML is only another Integration's Component is no Island Host. A scripted wrapper, such as a Kita Component around a React Island or `({ children }) => children`, no longer overwrites that Island's attributes, which made React's `useId` differ from the server HTML on hydration.

The protected `finalizeIslandComponentRender` method of `IntegrationRenderer` is removed. The `finalizeIslandComponentRender` function exported by `@ecopages/core` now leaves a root that is already an Island Host untouched.

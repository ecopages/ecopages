---
'@ecopages/core': patch
---

An element now carries at most one Island Host: a scripted Component never stamps a root that is already another Component's Island Host. A wrapper, such as a Kita Component around a React Island or `({ children }) => children`, no longer overwrites that Island's attributes, which made React's `useId` differ from the server HTML on hydration.

The `finalizeIslandComponentRender` function exported by `@ecopages/core` leaves a root that is already an Island Host untouched.

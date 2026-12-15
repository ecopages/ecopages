---
'@ecopages/core': patch
---

`eco.component<A | B>` is now one component that accepts the props of `A` or of `B`. Before, a union of props, such as Radiant UI's `RuiButtonProps`, made JSX reject every use of the component.

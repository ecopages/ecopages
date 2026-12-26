---
'@ecopages/solid': patch
---

Fix three rendering defects:

- `createUniqueId` in the children a Solid tree passes to a component of another integration no longer repeats ids used elsewhere in the document.
- `eco.component({ render })`, with `render` written as a shorthand property, no longer fails with a syntax error in development.
- When a streamed render reaches the time limit before its shell is ready, its fallbacks now render in the context of their own render, not of another render of the same request, so a component of another integration in them resolves where it is.

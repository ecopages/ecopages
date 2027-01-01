---
'@ecopages/solid': patch
---

Return static HTML from `ctx.renderPartial()` for a Component that is not declared with `island`, as React does. Solid made it an Island Host whenever it had a browser module, which in development is every file, so it hydrated in development and could stay static in production. Declare the Component with `island` to hydrate it.

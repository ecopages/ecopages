---
'@ecopages/core': patch
---

Type `import page from './page.html'`: the default export is an HTML Page view with no props, which `ctx.render()` and `ctx.renderPartial()` take. Apps get it through `.eco/types.d.ts`.

---
'@ecopages/core': patch
---

Fix three types that rejected valid apps:

- `defineConfig(() => ({ build: { standalone: false } }))` compiles; the option was read as `boolean` in a factory without parameters.
- `app.notFound()`, `app.serverError()`, `app.errorPage()` and the other error page methods accept a view that takes no props.
- `eco.layout()` accepts `children` wider than the element the Layout returns, so `eco.layout<string, LayoutProps<unknown>>` can wrap Pages of several Integrations.

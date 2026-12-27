---
'@ecopages/react-router': minor
'@ecopages/core': minor
'@ecopages/react': patch
'@ecopages/browser-router': patch
---

React router keeps the last 50 pages it fetched, as the browser router does, so a link or a step back to one shows it without a request. A static page is kept until the visitor leaves the site, and a `cache: { revalidate: N }` page for at most N seconds. A `cache: 'dynamic'` page is still fetched on every visit, and so is a view that a handler renders with `ctx.render()`: it is now sent with `Cache-Control: no-store` unless the handler sets that header. Before, the browser router kept such a view until the visitor left the site.

A page of `app.static()` is now sent with the `Cache-Control` of its own cache strategy, as a page in the pages directory is. It was sent without one. When a part of such a page fails to render, the response is an error instead of the page with its fallback, unless the page is dynamic.

To show a dynamic page again without a request for a short time, set `keepDynamicPages` to a number of seconds. It works in a production build; `ecopages dev` asks the server on every visit:

```ts
reactPlugin({ router: ecoRouter({ keepDynamicPages: 30 }) });
```

A call of a server function drops every kept page. If your app changes data another way, such as with its own `fetch`, and shows it on static or timed pages, call `clearNavigationHtmlCache()` from `@ecopages/core/client` after the change. A navigation to the page that is shown always asks the server.

The browser router now keeps 50 pages too, where it had no limit. Both routers ask the server again for a link that redirected to another page, such as one a guard sent to the sign-in page. A page that was still loading when its URL was invalidated is no longer kept by either router.

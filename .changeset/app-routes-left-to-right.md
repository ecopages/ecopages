---
'@ecopages/core': minor
---

Routes in `app.ts` that match the same URL, WebSocket routes included, are now compared segment by segment from the left. At the first difference a literal wins over a param, and a param over a wildcard or catch-all. Before, core added up points per segment, so a longer route made of params could win over a literal prefix:

```ts
app.get('/:org/:project/:issue', showIssue);
app.group('/admin', (r) => r.get('/*', showAdmin), { middleware: [requireAdmin] });
```

`GET /admin/files/7` went to `showIssue`, and `requireAdmin` never ran. It now goes to `showAdmin`, after `requireAdmin`. The same holds for routes registered with `app.get()` and the other methods, in groups, by `defineApiHandler` and with `app.websocket()`. File routes keep their order.

You are affected if two routes with the same method, or two WebSocket routes, match one URL, and one of these is true:

- One has a literal where the other has a param, and the segments before it are the same or there are none, such as `/admin/*` and `/:org/:project/:issue`, or `/docs/:slug` and `/:section/intro`. The one with the literal now answers.
- One is the other plus a wildcard or catch-all, such as `/admin` and `/admin/*`. The shorter one now answers `/admin`; the wildcard did before.
- One has segments after a wildcard, such as `/files/*/raw` and `/files/:id`. The param now answers; the wildcard did before. Segments after a wildcard were never compared with the URL.
- One has a param with a suffix where the other has a bare param, such as `/:name.md/:id` and `/:name/edit`. The suffix now answers `/x.md/edit`.

**Check your guards.** Only the middleware of the route that answers runs, so in each of these cases the middleware of the route that no longer answers does not run. If it guarded that URL, add it to the route that answers now:

- With `/:org/admin` guarded and `/acme/*` open, `GET /acme/admin` ran the guard. It now goes to `/acme/*`, without it.
- A WebSocket route often checks the caller in its `context()`, and only that of the route that answers runs. With `/admin/:id/:view` and `/:room/log/live`, a connection to `/admin/log/live` went to the second. It now goes to the first.
- With `/admin/*` guarded and `/admin` open, `GET /admin` ran the guard. It now goes to `/admin`, without it. Startup warns if `/admin` has no middleware at all. With other middleware on `/admin`, such as a session, startup warns only if `/admin/*` has a guard made with `createGuard()` and `/admin` has none. Any guard on `/admin`, even a weaker one, turns the warning off, and a check written another way is not known as a guard, so look at these routes yourself. If everyone may open `/admin`, add `anyone` to its `middleware`.

Startup does not compare WebSocket routes. To check an app, list its routes with `*`, `[...param]` or a param. For each one, look for a route with the same method, or another WebSocket route, that matches one of its URLs, and request that URL.

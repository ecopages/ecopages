---
'@ecopages/core': minor
---

Routes in `app.ts` that match the same URL are now compared segment by segment from the left. At the first difference a literal wins over a param, and a param over a wildcard or catch-all. Before, core added up points per segment, so a longer route made of params could win over a literal prefix:

```ts
app.get('/:org/:project/:issue', showIssue);
app.group('/admin', (r) => r.get('/*', showAdmin), { middleware: [requireAdmin] });
```

`GET /admin/files/7` went to `showIssue`, and `requireAdmin` never ran. It now goes to `showAdmin`, after `requireAdmin`. The same holds for routes registered with `app.get()` and the other methods, in groups and by `defineApiHandler`. File routes and WebSocket routes keep their order.

You are affected if two routes with the same method match one URL, and either:

- one starts with a literal where the other has a param, such as `/admin/*` and `/:org/:project/:issue`, or `/docs/:slug` and `/:section/intro`. The one with the literal now answers.
- one is the other plus a wildcard or catch-all, such as `/admin` and `/admin/*`. The shorter one now answers `/admin`. The wildcard did before, so if its middleware guarded `/admin`, add the middleware to that route too.

To check an app, list its routes with `*`, `[...param]` or a param in an early segment. For each one, look for a route with the same method that matches one of its URLs, and request that URL.

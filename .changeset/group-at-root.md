---
'@ecopages/core': minor
---

Both forms of `app.group()` join the prefix and the route path in the same way:

- `app.group('/', ...)` can hold a route at `/`. It failed with `Invalid route path for GET: ""`.
- `app.group('/api', (r) => r.get('users', ...))` registers `/api/users`. It registered `/apiusers`, so `/api/users` was not found. If your app requests `/apiusers`, change the request.
- Doubled slashes are one slash: `/users` in the prefix `/api//` is `/api/users`.
- An empty route path is an error in both forms. In the callback form it stood for the prefix: use `/` for that.

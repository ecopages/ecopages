---
'@ecopages/core': minor
---

`createGuard()` makes a middleware that decides who may go on. It refuses with a `Response` or an `HttpError`, and lets the request through by returning `next(locals)`. Nothing behind it runs before it has decided. It works in the `middleware` list of a Page, a route and an endpoint, and inside `composeMiddleware()`.

```ts
export const requireEditor = createGuard(async (ctx, next) => {
	const user = await readUser(ctx.request);
	if (!user) throw HttpError.Unauthorized();
	if (user.role !== 'editor') throw HttpError.Forbidden();
	return next({ user });
});
```

A guard that builds on others takes them first, and gets their locals:

```ts
export const requireAdmin = createGuard([requireEditor], ({ locals }, next) => {
	if (!locals.user.isAdmin) throw HttpError.Forbidden();
	return next();
});
```

`anyone` says that everyone may go on. List it where Ecopages reports a missing guard and there should be none: on a server function, or on a route beside a guarded wildcard. It checks nothing, and it is no guard.

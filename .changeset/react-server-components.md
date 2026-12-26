---
'@ecopages/react': minor
'@ecopages/core': patch
---

React server components and server functions, as an experimental option: `serverComponent()` renders on the server only, and browser code calls a `serverFunction()` that the server runs. Both come from `@ecopages/react/server`, and `useRefresh()` and `ServerFunctionError` from `@ecopages/react/client`.

Every function names who may call it. A guard on a Page does not protect the functions the Page uses, and a guard on a function does not check that a record belongs to the caller: do that in the handler.

```tsx
export const Product = serverComponent({
	input: z.object({ id: z.string() }),
	render: async ({ id }) => <h2>{(await db.product(id)).name}</h2>,
});

export const renameProduct = serverFunction({
	input: z.object({ id: z.string(), name: z.string() }),
	middleware: [requireEditor],
	handler: ({ input, locals }) => db.renameOwn(locals.user.id, input.id, input.name),
});
```

`IntegrationPlugin` has `importQuery()`, for an Integration that builds a variant of the modules some file imports.

They render React components only: a component of another Integration fails there with an error, unless the Page passes it in as children.

A component with a `lazy` script loads it also inside a server component and in the React a function returns.

Server components run with React's own build for them, so `cache()` works, and a `'use client'` component of an installed package can be rendered in one. They can import `react-dom/server` too, to make an HTML string such as an email.

Turn it on with `reactPlugin({ experimental: { serverComponents: true } })`, and install `react-server-dom-parcel` at the version of `react`, 19.3.1 or later. An app without the option needs neither and builds the same browser files as before. Browser code that imports `@ecopages/react/server` without it fails, in development and in the build.

When a refetch of the page fails during development, the error overlay now shows what the server answered, not only its status.

---
'@ecopages/react-server': minor
'@ecopages/core': patch
---

`@ecopages/react-server` is new and experimental: React components that render on the server only, and functions that browser code calls and the server runs.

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

Turn it on with `reactPlugin({ serverComponents: serverComponents() })`, and install `react-server-dom-parcel` at the version of `react`. An app without the option builds the same browser files as before.

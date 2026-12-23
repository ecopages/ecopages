---
'@ecopages/core': minor
---

Replace the `composeChildren` hook of an Integration renderer with `composePage`. It returns the Page inside its Layouts as one component, and core renders it like a Page: it resolves the Foreign Children of the Page and its Layouts, and the Page can stream.

```ts
// Before
composeChildren: ({ page, layouts }) =>
	async (context) => ({
		children: await renderToHtml(nest(page, layouts)),
	});

// After
composePage: ({ page, layouts }) => ({
	component: Object.assign((props) => nest({ ...page, props }, layouts), { config: page.component.config }),
	props: page.props,
});
```

`composePage` can return `undefined` to let core render the Layouts around the Page. It receives no `foreignChildRoots`, and `ComposedPage` replaces the `DocumentShellComposeChildrenContext` and `DocumentShellComposeChildrenResult` types. The input of `renderComponent` and `streamComponent` has a new `documentPart`: `'page'`, `'layout'` or `'html'`. `ComposedPage` can have `readMarkup` and `findLayoutWithoutChildren`, which report a Layout that drops its children.

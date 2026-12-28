---
'@ecopages/core': minor
'@ecopages/react': minor
---

A React component can be interactive on a Page that does not hydrate: `eco.component({ island: true })`. Set `reactPlugin({ hydratePages: false })` for such Pages. Before, a React Page without a `router` or `explicitGraph: true` was HTML only.

`island` also takes one trigger, which delays the code of the component and its hydration. A click that comes too early is kept and runs once the component has hydrated, with or without a trigger. A submit that comes too early is kept only with a trigger, once the island's script has run on the page.

```tsx
export const AddToCart = eco.component({
	island: { 'on:visible': true }, // or { 'on:idle': true }, { 'on:interaction': 'mouseenter,focusin' }
	render: ({ productId }: { productId: string }) => <AddToCartButton productId={productId} />,
});
```

An island takes JSON props and no children, and renders one root element; anything else is an error that names the component. On a Page that hydrates, the option changes nothing.

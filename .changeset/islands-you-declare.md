---
'@ecopages/core': minor
'@ecopages/react': minor
---

A React component can be interactive on a Page that does not hydrate: `eco.component({ island: true })`. Before, a React Page without a `router` or `explicitGraph` was HTML only.

`island` also takes one trigger, which delays the code of the component and its hydration. A click or submit that comes too early is kept and replayed.

```tsx
export const AddToCart = eco.component({
	island: { 'on:visible': true }, // or { 'on:idle': true }, { 'on:interaction': 'mouseenter,focusin' }
	render: ({ productId }: { productId: string }) => <AddToCartButton productId={productId} />,
});
```

An island takes JSON props and no children, and renders one root element; anything else is an error that names the component. On a Page that hydrates, the option changes nothing.

---
'@ecopages/core': minor
'@ecopages/react': minor
---

A React component can be interactive on a Page that does not hydrate: `eco.component({ island: true })`. Before, a React Page without a `router` or `explicitGraph: true` (now `hydratePages`) was HTML only.

`island` also takes one trigger, which delays the code of the component and its hydration. A React component with a trigger keeps a click or submit that comes too early, and replays it, once the island's script has run on the page; an earlier one is lost, and so is one on an `island: true` component before it hydrates.

```tsx
export const AddToCart = eco.component({
	island: { 'on:visible': true }, // or { 'on:idle': true }, { 'on:interaction': 'mouseenter,focusin' }
	render: ({ productId }: { productId: string }) => <AddToCartButton productId={productId} />,
});
```

An island takes JSON props and no children, and renders one root element; anything else is an error that names the component. On a Page that hydrates, the option changes nothing.

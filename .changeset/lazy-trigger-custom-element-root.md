---
'@ecopages/core': patch
---

A Component whose root is a Radiant custom element, rendered by Ecopages JSX with `radiant: true`, gets its `data-eco-trigger`, so its lazy scripts load. The attribute was dropped when the custom element was server-rendered, whether the Component rendered the element itself or through a nested component. The same holds for a root with a `key`, which rendered as `[object Object]`, and for a fragment whose first element has one.

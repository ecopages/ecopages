---
'@ecopages/react': patch
---

A component loaded with `dynamic()` without `ssr: true` hydrates without a mismatch outside `ClientOnly`: the browser first renders nothing in its place, as the server does, then loads it. TypeScript accepts props on the component.

Put a `<Suspense>` close around such a component. While it loads, React shows the fallback of the nearest `<Suspense>` in place of everything inside it, so one high in the page hides content the server already rendered.

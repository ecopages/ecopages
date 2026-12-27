---
'@ecopages/react': patch
---

A component loaded with `dynamic()` without `ssr: true` hydrates without a mismatch outside `ClientOnly`: the browser first renders nothing in its place, as the server does, then loads it. TypeScript checks the props against those of the loaded component; it refused every prop before.

Put a `<Suspense>` close around such a component. While it loads, React shows the fallback of the nearest `<Suspense>` in place of everything inside it, so one high in the page hides content the server already rendered.

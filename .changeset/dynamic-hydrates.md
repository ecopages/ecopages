---
'@ecopages/react': patch
---

A component loaded with `dynamic()` without `ssr: true` hydrates without a mismatch outside `ClientOnly`: the browser first renders nothing in its place, as the server does, then loads it. TypeScript accepts props on the component.

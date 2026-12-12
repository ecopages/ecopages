---
'@ecopages/core': patch
---

Fix `ecopages dev` answering 404 for a browser module whose path holds an underscore-wrapped segment, such as a pnpm store folder `@ecopages+docs-kit@0.12.0_@ecopages+browser-router@0.12.0_<hash>`. Dev transform URLs now percent-encode each path segment and nothing else, so a dynamic route segment `[slug]` appears as `%5Bslug%5D` instead of `_slug_`, and every path decodes back to itself.

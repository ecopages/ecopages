---
'@ecopages/core': patch
---

Fix a standalone build that stopped with "The server imports <package> from <file>, which does not resolve there" when app code imports a dependency of `@ecopages/core` that the app does not declare, under an isolated install (pnpm, or Bun's isolated linker). The server build already loads that package from core's install; the standalone copy now finds and copies it from there too.

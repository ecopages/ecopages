---
'@ecopages/core': minor
---

An MDX Page that declares `cache` or `stream` on its `config`, or exports `stream`, now fails the build and the page in development, as `export const cache` and `middleware` already did. Core ignored them before, so the page was static and did not stream. Import the MDX file into an `eco.page()` Page that declares them, and keep it outside `src/pages`.

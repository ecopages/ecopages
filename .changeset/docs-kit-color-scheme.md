---
'@ecopages/docs-kit': minor
---

Add the `colorScheme` option of `defineDocs()`: `storageKey`, `classes` and `attribute` choose how the colour scheme is saved and marked on `<html>`, and `queryKey` lets a link such as `?theme=dark` pick the scheme for the page it opens without saving it. The boot script and the theme toggle read the same options. `DOCS_COLOR_SCHEME_BOOT_SCRIPT` and `DOCS_COLOR_SCHEME_OPTIONS` are replaced by `docsColorSchemeBootScript(docs)`: declare `{ content: docsColorSchemeBootScript(docs) }` in the Html's scripts.

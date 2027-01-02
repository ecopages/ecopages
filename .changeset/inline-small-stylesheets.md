---
'@ecopages/core': minor
---

A production build now inlines each stylesheet under 4096 bytes in a `<style>` element, following the new `build.inlineStylesheets` option (`'auto'`, `'always'` or `'never'`). Set `'never'` to keep every stylesheet linked, for example under a Content Security Policy that forbids inline styles.

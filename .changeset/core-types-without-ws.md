---
'@ecopages/core': patch
---

The published types of core no longer import `ws`, which ships without types of its own. An app with `skipLibCheck: false` no longer gets the error `TS7016` for `ws`.

---
'@ecopages/core': patch
---

In `ecopages dev`, a Page that lists a content collection now shows an entry created or deleted while the dev server runs after it hydrates. The browser module kept the old list, so hydration replaced the server-rendered list with it.

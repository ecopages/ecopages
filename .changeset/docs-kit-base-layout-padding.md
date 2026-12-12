---
'@ecopages/docs-kit': minor
---

The base layout's `<main>` (`.docs-base-layout__main`) no longer has padding, so a page outside the docs, such as a homepage, sets its own spacing. A page that relied on it adds its own, such as `padding: 2rem 1rem`, and `3rem 2rem` from 48rem up. Docs pages are unchanged.

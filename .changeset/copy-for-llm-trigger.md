---
'@ecopages/docs-kit': patch
---

Fix Copy for LLM in two ways. It no longer reports an error where the Clipboard API is missing, such as a page served over plain HTTP, with `@ecopages/jsx` 0.16. The button also keeps keyboard focus while it copies: it is now `aria-disabled` instead of `disabled` meanwhile.

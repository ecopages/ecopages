---
'@ecopages/docs-kit': patch
---

Fix Copy for LLM: it no longer reports an error where the Clipboard API is missing, such as a page served over plain HTTP, with `@ecopages/jsx` 0.16, and its button keeps keyboard focus while it copies (it is now `aria-disabled` instead of `disabled` meanwhile). `copyTextToClipboard` now gives focus back to whatever had it just before the copy, so it no longer pulls focus away from where the user moved; its second argument is ignored.

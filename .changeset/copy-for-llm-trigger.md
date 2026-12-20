---
'@ecopages/docs-kit': minor
---

Copy for LLM keeps keyboard focus while it copies: its button is now `aria-disabled` instead of `disabled` meanwhile. `copyTextToClipboard` gives focus back to whatever had it just before the copy, not to the trigger, and ignores its second argument.

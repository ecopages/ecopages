---
'@ecopages/docs-kit': minor
---

Breaking, acceptable before 1.0: `copyTextToClipboard` takes only the text, so drop its second argument; without the Clipboard API it now gives focus back to whatever had it just before the copy, including an element in an open shadow root. Copy for LLM keeps keyboard focus while it copies: its button is `aria-disabled` instead of `disabled` meanwhile.

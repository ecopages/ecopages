---
'@ecopages/docs-kit': patch
---

Fix extraction of a JSX block written on one line, such as `<Callout>Hi <code>x</code>.</Callout>`: it stays a paragraph of its own in the Markdown twin and `llms.txt` instead of running the whole page together, and an HTML `<code>` holding only text becomes inline code.

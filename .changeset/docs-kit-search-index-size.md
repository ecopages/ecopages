---
'@ecopages/docs-kit': patch
---

The search index is about 5% smaller: each term is one line that shares its prefix with the line before, and postings are written as text. Ranking is unchanged; an index written before must be rebuilt.

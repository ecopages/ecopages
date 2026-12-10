---
'@ecopages/docs-kit': patch
---

The MiniSearch index ranks a page's top before its sections, matches a singular to its plural, splits words at symbols and matches only the last query term as a prefix. Snippets are at most 100 characters (`SEARCH_SNIPPET_LENGTH`) and the index file is about 30% smaller; an index written before must be rebuilt.

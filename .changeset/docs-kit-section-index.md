---
'@ecopages/docs-kit': patch
---

A docs section without `content/docs/<section>/index.mdx` no longer answers 404 at `<root>/<section>`: `docsPage()` serves a generated landing page there, listing the section's pages with their badges and descriptions, with a Markdown twin, a line in `llms.txt`, a search record and a sitemap entry. An authored `index.mdx` still replaces it.

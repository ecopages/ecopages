---
'@ecopages/docs-kit': minor
---

Add `@ecopages/docs-kit`. `defineDocs()` returns the MDX preset and content collection for a docs site, plus opt-in features: `markdownTwin` serves each page as Markdown at `/docs/<section>/<slug>.md`, `llmsTxt` writes `/llms.txt`, and `mermaid` renders Mermaid blocks. A feature left off adds no plugin and no route. `docs.files.markdownTwin(entries)` and `docs.files.llmsTxt(entries)` are Generated Files, and `docs.extract(entry, appConfig)` returns a page's Markdown and its sections, with the ids the rendered headings carry.

---
'@ecopages/docs-kit': minor
---

Add `@ecopages/docs-kit`. `defineDocs()` describes a docs site, its content collection, sections and opt-in features, and loads no build tooling, so Pages import the same config for `docs.urls`. `markdownTwin` serves each page as Markdown at `/docs/<section>/<slug>.md`, `llmsTxt` writes `/llms.txt` with a preamble read from a Markdown file the site owns, and `mermaid` renders Mermaid blocks; a feature left off adds no plugin and no URL. The build-only entries do the rest: `docsMdx(docs)` from `@ecopages/docs-kit/mdx` is the MDX preset, and `llmsTxtFile(docs, entries)` and `markdownTwinFile(docs, entries)` from `@ecopages/docs-kit/files` are the Generated Files. `extractDoc()` reads an MDX page into Markdown and sections, with the ids the rendered headings carry.

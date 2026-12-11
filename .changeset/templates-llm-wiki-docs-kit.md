---
'ecopages': minor
---

The `llm-wiki` template is built on `@ecopages/docs-kit`: its Html, layout, theme toggle, Copy for LLM, pagination, error pages and Mermaid diagrams come from the kit, and wiki pages keep their `/wiki/<category>/<page>` URLs. Each page's Markdown twin is a Generated File, so a clean build writes it and `Accept: text/markdown` on the page URL answers it with `Vary: Accept`; a missing page asked for as Markdown answers with `/404.md`. The `?format=md` query no longer selects Markdown: use the `.md` twin or the `Accept` header. `/api/wiki/<category>/<page>` now answers, and ingest writes a generated file only when its contents change, so an unchanged vault raises no watch event in `ecopages dev`.

---
title: LLM Wiki Site
summary: runtime behavior and operational boundaries of the browsable site
sources: []
updated: 2026-12-11
---

# LLM Wiki Site

The optional Ecopages app turns the parent `wiki/` vault into a browsable documentation site built on `@ecopages/docs-kit`. The vault remains the source of truth; the app-generated collection is disposable output.

## Content pipeline

On `pnpm dev` and `pnpm build`, the ingest processor reads `../wiki/`, validates page frontmatter, rewrites supported relative Markdown links, and writes MDX files to `src/content/wiki/`. It also generates the sidebar sort data, and rewrites the vault-root `index.md` catalog from each page's `summary`.

Never edit the generated collection or `index.md` by hand. Make content changes in the vault (including `summary`), then let the next dev/build run regenerate them.

## Runtime capabilities

- `/` is the catalog Page. `/wiki` redirects there.
- The catalog Page opens the same search palette as the header.
- Wiki pages render at `/wiki/<category>/<page>` in the docs kit's layout: sidebar, breadcrumbs, a copy-for-LLM control that fetches the page's Markdown twin, previous and next links, and a table of contents.
- The catalog and error Pages use the same layout without breadcrumbs.
- `WIKI_HOME_SLUG` is an opt-in override: when set, `/` redirects to that wiki page instead of the catalog.
- Source names in frontmatter render as links to `/sources/<source-name>.md`, which `src/pages/sources/[name].md.file.ts` serves from `../sources/`.
- The header search palette (`<docs-search>` from `@ecopages/docs-kit` on Radiant UI's command palette) reads the generated `/search-index.json`; `GET /api/search?q=<query>` answers from the same index in `dev` and `start`, so both rank a query alike.
- Markdown retrieval is available from the page URL through Accept negotiation, from its `.md` twin, and from `GET /api/wiki/<category>/<page>`. A missing page asked for as Markdown answers with `/404.md`. See [agent markdown access](../concept/agent-markdown-access.md).

## Operational boundary

`pnpm preview` serves static build output. It can serve generated `.md` files and the browser search index, but it does not serve API routes or content negotiation. Use `pnpm dev` during authoring and `pnpm start` when testing the server behavior.

## Reference implementation

- `app/src/docs.config.ts` describes the site for the docs kit; `app/eco.config.ts` passes it to `withDocs()` and registers the ingest processor before the content processor.
- `app/src/lib/obsidian/` owns the ingest build plugin and Obsidian vault mirroring.
- `app/src/lib/wiki/` owns vault load, ingest, catalog markdown, and link rewriting.
- `app/src/pages/wiki/[...slug].md.file.ts` writes each page's Markdown twin; `app/src/lib/md-response/` owns the `/api/wiki` route.
- `app/src/lib/search/` owns the search index and API route.

See [wiki structure](../concept/wiki-structure.md) for the vault contract and [maintain the wiki](../recipe/maintain-wiki.md) for the authoring workflow.

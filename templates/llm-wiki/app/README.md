# LLM Wiki site (`app/`)

Self-contained Ecopages app that renders the parent [`../wiki`](../wiki) vault as browsable docs at `/wiki`, built on [`@ecopages/docs-kit`](https://ecopages.app/docs/ecosystem/docs-kit). Run package commands from this directory; the CLI manifest marks it as the runnable package directory.

Framework skill packs live in the vault root at [`../.agents`](../.agents). See [`../AGENTS.md`](../AGENTS.md).

## Content pipeline

- Source of truth: `../wiki/`. The default auto mode accepts either category
  directories (`wiki/<category>/<page>.md`) or flat files with `category` in
  frontmatter; mixed layouts fail fast.
- Generated: `src/content/wiki` is written from the vault on every `pnpm dev` / `pnpm build`. Ingest replaces a file that already exists, and deletes the generated file of a page you removed from the vault.
- Ingest: `src/lib/wiki/ingest.ts` validates frontmatter, normalizes both layouts to
  category/page slugs, and regenerates `../index.md`. Link rewrite lives in `src/lib/wiki/links.ts`.
- Diagrams: the docs kit's `mermaid` feature renders `mermaid` code blocks to inline SVG with Pele while the page compiles, so no diagram JavaScript reaches the browser. An invalid diagram fails `dev` and `build` with the file and line:column. Diagram colours follow the light and dark theme, with no re-render.
- Nav / sort: the root `../wiki/sortspec.md` orders categories; each category's `sortspec.md` orders pages. Ingest writes the result to `src/content/wiki-sort-order.json` only when the order changed, so an unchanged vault does not restart `ecopages dev`.

## Site shell (`@ecopages/docs-kit`)

`src/docs.config.ts` describes the site once with `defineDocs()`: its title, logo and icons, the wiki collection, the sidebar sections (the categories, in sortspec order) and the kit features. `eco.config.ts` passes it to `withDocs()`, which adds the Ecopages JSX Integration with the kit's MDX preset, the content processor and the sitemap, and registers the ingest processor first so the collection is filled before the content processor scans it.

| File                                  | Role                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/includes/html.tsx`               | The kit's `DocsHtml`: head, SEO, JSON-LD, the Markdown alternate link and the colour-scheme boot |
| `src/layouts/wiki-layout.ts`          | The kit's `docsLayout()` with the wiki sidebar, for the catalog: header, search, theme toggle    |
| `src/pages/wiki/[...slug]/index.tsx`  | The kit's `docsPage()` for every wiki page, with its cited sources below the body                |
| `src/pages/wiki/[...slug].md.file.ts` | The kit's Markdown twin of each page, `/wiki/<category>/<page>.md`                               |
| `src/pages/sources/[name].md.file.ts` | Each raw source in `../sources/`, at `/sources/<name>.md`                                        |
| `src/pages/404.tsx`, `500.tsx`        | The kit's `docsErrorPage()` with the wiki sidebar                                                |
| `src/pages/404.md.file.ts`            | The kit's `/404.md`, the not-found page for agents                                               |
| `src/pages/index.md.file.ts`          | The kit's `/index.md`, the home page for agents                                                  |
| `src/pages/llms.txt.file.ts`          | The kit's `/llms.txt`, every page's twin by category                                             |
| `src/pages/search-index.json.file.ts` | The browser search index, which `/api/search` also ranks with                                    |

`defineDocs({ root: '/wiki' })` serves the pages under `/wiki` and `labels` names the kit's text after the wiki (the Wiki crumb, the search placeholder, the sidebar). `src/layouts/wiki-layout-options.ts` gives every wiki layout its sidebar id and a Home crumb, so a trail reads Home / Wiki / Category / Page. A page's `summary` is its kit `description`. The search index stays the wiki's own: `/api/search` builds the same index at run time, where the kit's build-only `searchIndexFile()` cannot load. `../index.md` remains the vault catalog an agent working in the repository reads; `/llms.txt` is the site's.

## Systems (`src/lib`)

| System          | Role                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **obsidian**    | Build-plugin watch/rebuild, and `pnpm sync:obsidian` which asks before copying into the vault                                   |
| **wiki**        | Vault load, ingest, catalog, graph lint, link rewrite ([README](./src/lib/wiki/README.md))                                      |
| **md-response** | The `/api/wiki/[...slug]` Markdown route                                                                                        |
| **search**      | Wiki pages as Search records for the docs kit's MiniSearch index, `/api/search` for agents; `search-index.json` for the palette |

## Commands

```bash
pnpm install
pnpm dev
pnpm build
pnpm start
pnpm preview
pnpm sync:obsidian
pnpm lint:wiki
pnpm test
pnpm typecheck
```

`pnpm sync:obsidian` shows the destination directory and asks before copying. A second question asks whether to clear that directory. The default is no, so existing unrelated files stay. `pnpm sync:obsidian -- --yes` copies without asking. Add `--clear` to delete the destination first, including with `--yes`. The command throws when `OBSIDIAN_VAULT_PATH` is unset.

## Agent markdown

```bash
curl -sH 'Accept: text/markdown' http://localhost:3333/wiki/app/demo
curl -s http://localhost:3333/wiki/app/demo.md
curl -s http://localhost:3333/api/wiki/app/demo
curl -s 'http://localhost:3333/api/search?q=demo'
```

HTML pages advertise `<link rel="alternate" type="text/markdown">`. Core answers a page URL with its `.md` twin when the request prefers `text/markdown`, with `Vary: Accept`, and a missing path with `/404.md`. `/api/search`, `/api/wiki/...`, and Accept negotiation require `dev` or `start`; static `preview` serves the `.md` twins and `search-index.json` only.

## Notes

Catalog generation preserves pages with duplicate titles. Wiki graph lint resolves inline and reference links while ignoring code examples and images. The Obsidian mirror uses explicit TypeScript import extensions so Node can run it directly.

`pnpm typecheck` runs `ecopages types` first, which ingests the vault and writes the collection's types. The template declares TypeScript typings explicitly for checking workspace framework sources; `allowImportingTsExtensions` supports Node’s explicit `.ts` imports without emitting JavaScript.

# Ecopages Docs

Public documentation app for the framework (ecopages.app), built on [`@ecopages/docs-kit`](../../packages/docs-kit/README.md). `src/docs.config.ts` describes the site once; the kit supplies the MDX preset (heading ids, build-time Pierre highlighting with a Copy button on every fence, Mermaid), the Html and its SEO head, the header, the layouts, the docs route, the 404 page, the table of contents, the theme toggle, code tabs, the search palette, Copy for LLM, the Markdown twins and `llms.txt`; `withDocs()` in `eco.config.ts` registers the Integration and the content processor. The site keeps its homepage, its About, Contact and Privacy pages, its 500 page, the components its MDX pages demo, the developer area and the Building with Ecopages agent skill, whose source is `src/agent-skills/building-with-ecopages` and which the kit serves under `/.well-known/agent-skills/building-with-ecopages/`. The version chip beside the logo reads `packages/ecopages/package.json`; Version Packages copies that same version onto the workspace root manifest.

The default Open Graph and Twitter preview uses `src/public/assets/images/default-og.png`, the `site.image` of `src/docs.config.ts`, when a Page has no custom image.

## Developer area

`/dev` holds the architecture pages for people who change the framework. The pages are MDX in `src/content/dev`, a collection of their own, so the docs sidebar, pagination, `llms.txt` and the docs header search never list them; the header search of the area itself, which loads its own index, finds only them. Each sets `noindex`, which keeps it out of `sitemap.xml`. Nothing site-wide links to the area: not the footer, not the docs sidebar. Four public pages (Architecture, HMR, Custom Integration, Deployment) link to the matching page, the last three from a short "Under the hood" note at their end. The area has its own sidebar (`src/lib/dev-nav.ts`), grouped by the `section` frontmatter value: Overview, Build, Rendering, Development, HMR and Packages (one page per complex package: routers, Processors and Integrations). `src/content/dev/index.mdx` is the overview served at `/dev`; every other page is served at the flat URL `/dev/<slug>`. Each page lists the code it describes in `sources:`; the field is metadata and no CI check reads it.

## Local development

```bash
pnpm dev
```

Copy `.env.example` to `.env` and adjust port/base URL if needed.

`pnpm typecheck` checks the app with `tsc`; the root `pnpm run typecheck` includes it. It runs `ecopages types` first, which loads `eco.config.ts` so the content processor writes the typed `ecopages:content/*` declarations that a fresh checkout does not have. Unit tests run with `pnpm test`, and the `*.test.browser.ts` files run in the root `browser` Vitest project.

The docs app deliberately does not prewarm the entire collection in development. Broad route prewarming competes
with interactive navigation for the same page-build pipeline; pages are rendered on demand instead. Client navigation
uses hover-only prefetching so the large sidebar does not fill that same server queue with speculative renders.

## Debugging slow first page load

Docs pages compile client JS on first open in dev. If a page feels slow, use the startup trace to see where time goes.

| Variable                      | Purpose                                                                  |
| ----------------------------- | ------------------------------------------------------------------------ |
| `ECOPAGES_STARTUP_TRACE=true` | Phase timings only — cleanest for perf work                              |
| `ECOPAGES_LOGGER_DEBUG=true`  | Same trace **plus** verbose core/processor logs (`ecopages dev --debug`) |

Example (trace only):

```bash
ECOPAGES_STARTUP_TRACE=true pnpm dev
```

Open a docs URL once, then check the terminal for `[ecopages:startup-trace]` lines. The `summary` row reports first-request SSR time, how many browser bundles ran, and total client JS bytes.

See also [packages/ecopages/README.md](../../packages/ecopages/README.md#debug-logging-and-startup-trace) for the other environment variables.

## Agent-facing surface

This app is documentation, not a hosted API. Agents should follow a progressive path:

1. **`/llms.txt`** — index only (when-to-use, CLI, section links). It is not a dump of every page body.
2. **`/docs/<section>/<slug>.md`** — one page as Markdown, without imports or components. HTML docs pages advertise that URL as `rel="alternate" type="text/markdown"`.
3. **`/.well-known/agent-skills/index.json`** then **`/.well-known/agent-skills/building-with-ecopages/SKILL.md`** — task-oriented build guide. Read one reference module, not the whole pack.

Route files under `src/pages` serve these outputs in development and emit them during `ecopages build`. Each Markdown URL is the HTML page pathname plus `.md`. Set `llms: false` to omit the Markdown output, alternate link and index entry. Absolute index links and `baseUrl` use the same `ECOPAGES_BASE_URL` setting.

`/search-index.json` is the docs header search's index, over the docs only. `/dev/search-index.json` is the developer area's, written by `collectionSearchIndexFile()` and loaded by the `/dev` layout through `docsLayout()`'s `searchIndex`. `sitemap.xml` is written during `ecopages build` (`extraUrls`: the kit's `/llms.txt`). `ecopages dev` does not generate or serve it.

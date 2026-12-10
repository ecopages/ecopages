# Docs App

## Content

- Docs live under `src/content/docs/<section>/<slug>.mdx` with YAML frontmatter (`title`, `description`, `order`, optional `llms`).
- Section titles and sidebar icons are configured in `src/content/docs.ts`.
- MDX modules resolve through `@ecopages/content-processor` (`ecopages:content/docs`).
- Sidebar navigation is built in `src/lib/content-nav.ts` from processor `entries`.
- Do not add layout or routing `export const config` in MDX files; the catch-all page owns routing and layout.
- The site is built on `@ecopages/docs-kit`. `src/docs.config.ts` describes it once with `defineDocs()`: the header identity, the `docs` collection, its sections, and the `mermaid`, `markdownTwin` and `llmsTxt` features. The header, sidebar layout, breadcrumb, pagination, table of contents, theme toggle, code tabs, search palette and fenced-code copy button are the kit's; do not copy them into the site.
- Each MDX document imports the interactive components it renders (`CodeTabs` from `@ecopages/docs-kit/code-tabs`, `RuiAlert`, `ApiField`, and so on). Extraction recognises `CodeTabs` by that import, so import it from the kit, never through a site re-export.
- `src/layouts/` wraps the kit's `BaseLayout` and `DocsLayout`: `docs-layout.tsx` holds `DocsLayout` (docs nav, Copy for LLM) and `DevLayout` (developer nav, `sidebarId="dev-sidebar"`), and `site-header.tsx` the version chip and the search palette both put in the header. `site.script.ts` is browser-only (router, code copy, `<docs-search>`); `site-elements.script.ts` and `docs-elements.script.ts` are `ssr: true` and import the kit's elements. Radiant and Lit hosts of the site's own register scripts the same way; guard `document` listeners with `isServer` from `@ecopages/radiant/is-server`.
- Prose styles must exclude `.unstyled` / `.unstyled *` so alerts, code tabs, and other chrome are not restyled by `.prose`.
- Prose `<table>` elements scroll horizontally in CSS (`display: block`, `max-width: 100%`, `overflow-x: auto`). Do not wrap them in MDX or rehype markup.

## Recipes

- `src/content/docs/recipes/` is the Recipes section. Each recipe is one page plus a fixture app under `examples/recipes/<name>/` (see its README); CI typechecks it and builds it with `pnpm run smoke:recipes`.
- Recipe code on a page comes from the fixture. Leave the body of fences with `file="<path from the repo root>"` and optional `region="<name>"` empty. `remarkSnippetInclude` (`src/lib/docs/snippet-include.ts`) fills them, and a `CodeTabs` tab that names a `file` (and optional `region`) instead of `code`, from the repository root.
- `src/lib/docs/content-remark-plugins.ts` is the site's content plugin list: `eco.config.ts` passes it to `docsMdx(docs, { remarkPlugins })`, and the Markdown twin and search index route files pass it too, so all three read the same snippets. The kit's MDX preset adds heading ids, Pierre highlighting and Mermaid. `src/styles/components/diagram.css` is the docs theme mapping for the diagrams.
- The brand palette in `src/styles/theme.css` overrides Radiant's raw tokens (`--background`, `--surface*`, `--primary`, `--secondary`, `--border`) in `:root`, as `light-dark()` pairs where dark mode differs. Do not override `--color-*` aliases: Radiant UI components read the raw tokens, and an alias override leaves two palettes on screen.

## Developer area

- `src/content/dev/<slug>.mdx` is the `dev` collection, served at `/dev/<slug>` by `src/pages/dev/[slug].tsx`; `index.mdx` is the overview served at `/dev` by `src/pages/dev/index.tsx`. It documents the framework's internals for maintainers. The `section` frontmatter value (`overview`, `build`, `rendering`, `development`, `hmr`, `packages`; see `DEV_SECTION_ORDER` in `src/content/dev.ts`) places a page in the sidebar and `order` sorts it. `sources:` is metadata, not checked in CI. Never link the area from the footer or site-wide navigation; only the "Under the hood" notes at the end of three public pages link in.
- The area is hidden: the docs sidebar, pagination and `llms.txt` read only the `docs` collection, every page sets `robots: DEV_ROBOTS` (`noindex`, which also drops it from `sitemap.xml`), and the only links in are the "Under the hood" notes at the end of three public pages (Deployment, Custom Integration, HMR).
- `DevLayout` (`src/layouts/docs-layout.tsx`) is the kit's `DocsLayout` with the developer sidebar and breadcrumb (`src/lib/dev-nav.ts`) under its own `sidebarId`. The header search covers the area too: `src/pages/search-index.json.file.ts` adds the `dev` collection to the index with `searchIndexFile()`'s `collections`, each record's section prefixed `Developers:`.
- Frontmatter requires `title`, `description`, `section` and `sources`: the repository paths the page describes, a directory ending in `/`. Keep them accurate: when the code a page lists changes, update the page. Diagrams are `mermaid` code fences.

## Configuration

- Register `contentProcessorPlugin()` from `@ecopages/content-processor/plugin` in `eco.config.ts`.
- `eco.config.ts` registers `docs.collections` plus the `dev` collection, and `docsMdx()` as the Integration's MDX options. Navigation helpers live in `src/lib/content-nav.ts` and `src/lib/dev-nav.ts`.
- Fenced code highlighting, the copy button and `CodeTabs` are the kit's ([Docs kit](/dev/docs-kit)). MDX strips up to two columns of indentation from each continuation line of a template literal, so indented `CodeTabs` code goes in a file under `src/snippets/` and the tab names it with `file`, a path from the repository root.
- `src/styles/tailwind.css` imports the kit's stylesheets after radiant-ui's; `src/styles/components/site-header.css` restyles the kit's header to the site's (solid bar, larger wordmark, no text links in the docs shell).

## Styling

- `eco.config.ts` registers `lightningCssProcessorPlugin` with the Tailwind v4 preset and the opt-in `suffixNesting()` plugin, which expands the Sass-style `&--x` / `&__x` nesting the stylesheets use. Browser `targets` repeat the PostCSS preset's former autoprefixer default. Keep the stylesheets in plain CSS nesting plus Tailwind `@apply`; there is no PostCSS in this app.

## Navigation

- Add or edit `<section>/<slug>.mdx` under `src/content/docs/` with frontmatter metadata.
- Reorder pages with the `order` field; reorder sections in `DOCS_SECTION_ORDER` (`src/content/docs.ts`).

## Page metadata

- Frontmatter requires `title` and `description`. Each Page's `metadata` passes `url`, `origin: appConfig.baseUrl` and, on docs and developer pages, its `breadcrumbs`, which `src/includes/seo.tsx` turns into canonical, Open Graph and BreadcrumbList JSON-LD.
- The kit's `markdownTwinFile()` serves each docs page as Markdown at its pathname plus `.md`, read through Extraction; the page advertises it as `rel="alternate"`. Set `llms: false` to omit the twin, alternate link and `llms.txt` entry, and `search: false` to leave a page out of the search index.
- `llms.txt` is the kit's `llmsTxtFile()`, with `src/content/llms-preamble.md` under its summary and the Agent skill as an extra section; `skill.txt` is the site's own route. `eco.config.ts` sets `baseUrl` from `configuredSiteOrigin()`, and absolute links use it.
- Sitemap is opt-in in core; this app enables it (`extraUrls`: `docs.sitemap.extraUrls` and `/skill.txt`; `exclude`: `/404`, `/500`). `/sitemap.xml` is not served by `ecopages dev`.

## Routing

- The catch-all page parses slug segments, finds the entry with `entries.find` on the joined slug, then lazy-loads MDX via `getComponent(entry.slug)`.
- Forward entry-specific deps with `getEntryDependencies(slug)`; the layout's components are discovered from its imports. MDX components are called as `Content({})`.

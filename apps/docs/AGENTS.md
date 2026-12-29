# Docs App

## Content

- Docs live under `src/content/docs/<section>/<slug>.mdx` (or one sub-level deep as `src/content/docs/<section>/<group>/index.mdx` and sibling `<page>.mdx` files) with YAML frontmatter (`title`, `description`, `order`, optional `llms`).
- Section titles and sidebar icons are the `sections` of `src/docs.config.ts`; their key order is the sidebar order.
- MDX modules resolve through `@ecopages/content-processor` (`ecopages:content/docs`).
- The docs sidebar is `docs.nav(entries)`, built by the kit from processor `entries`.
- Do not add layout or routing `export const config` in MDX files; the catch-all page owns routing and layout.
- The site is built on `@ecopages/docs-kit`. `src/docs.config.ts` describes it once with `defineDocs()`: the header identity and SEO defaults, the sections, and the features (`mermaid` on, `llmsTxt` with the preamble and the Agent skill, `search`); the `docs` collection is the kit's default. The Html and SEO head, header, layouts, breadcrumb, pagination, table of contents, theme toggle, code tabs, search palette, Copy for LLM and fenced-code copy button are the kit's; do not copy them into the site.
- Each MDX document imports the interactive components it renders (`CodeTabs` from `@ecopages/docs-kit/code-tabs`, `RuiAlert`, `ApiField`, and so on). Extraction recognises `CodeTabs` by that import, so import it from the kit, never through a site re-export.
- `src/layouts/site-layout.tsx` holds `siteLayout`, what every layout adds to the kit's: the Home crumb and the version chip after the brand. The docs route passes it to `docsPage()`, the homepage to `docsBaseLayout()`, the 404 to `docsErrorPage()`, and `src/layouts/dev-layout.ts` builds `DevLayout` from it with `docsLayout()`. `src/includes/html.tsx` renders the kit's `DocsHtml` and loads its scripts by package specifier: `@ecopages/docs-kit/elements` and `@ecopages/radiant-ui/chip` (the version chip), both `ssr: true`, and the browser-only `@ecopages/docs-kit/client`. Radiant and Lit hosts of the site's own register scripts the same way; guard `document` listeners with `isServer` from `@ecopages/radiant/is-server`.
- Prose styles must exclude `.unstyled` / `.unstyled *` so alerts, code tabs, and other chrome are not restyled by `.prose`.
- The kit's `rehypeTableScroll` wraps each Markdown table in a `div.docs-table-scroll` that scrolls horizontally. Do not wrap one yourself.

## Recipes

- `src/content/docs/recipes/` is the Recipes section. Each recipe is one page plus a fixture app under `examples/recipes/<name>/` (see `examples/recipes/README.md`), which CI typechecks and builds with `pnpm run smoke:recipes`. `agent-tools.mdx` has no fixture: its code comes from `templates/ecoshop`.
- Recipe code on a page comes from the fixture. Leave the body of fences with `file="<path from the repo root>"` and optional `region="<name>"` empty. `remarkSnippetInclude` (`src/lib/docs/snippet-include.ts`) fills them, and a `CodeTabs` tab that names a `file` (and optional `region`) instead of `code`, from the repository root.
- `src/lib/docs/content-remark-plugins.ts` is the site's content plugin list: `eco.config.ts` passes it to `withDocs()` as `mdx: { remarkPlugins }`, and the kit's Markdown twin and search index routes run that list too, so all three read the same snippets; a route file passes none. The kit's MDX preset adds heading ids, Pierre highlighting and Mermaid, and its stylesheets theme the diagrams.
- The brand palette in `src/styles/theme.css` overrides Radiant's raw tokens (`--background`, `--surface*`, `--primary`, `--secondary`, `--border`) in `:root`, as `light-dark()` pairs where dark mode differs. Do not override `--color-*` aliases: Radiant UI components read the raw tokens, and an alias override leaves two palettes on screen.

## Developer area

- `src/content/dev/<slug>.mdx` is the `dev` collection, served at `/dev/<slug>` by `src/pages/dev/[slug].tsx`; `index.mdx` is the overview served at `/dev` by `src/pages/dev/index.tsx`. It documents the framework's internals for maintainers. The `section` frontmatter value (`overview`, `build`, `rendering`, `development`, `hmr`, `packages`; see `DEV_SECTION_ORDER` in `src/content/dev.ts`) places a page in the sidebar and `order` sorts it. `sources:` is metadata, not checked in CI. Never link the area from the footer or site-wide navigation; only four public pages link in.
- The area is hidden: the docs sidebar, pagination and `llms.txt` read only the `docs` collection, every page sets `robots: DEV_ROBOTS` (`noindex`, which also drops it from `sitemap.xml`), and the only links in are on four public pages: Architecture, and the "Under the hood" notes that end HMR, Custom Integration and Deployment.
- `DevLayout` (`src/layouts/dev-layout.ts`) is the kit's `docsLayout()` with the developer sidebar (`buildDocsNav()` in `src/lib/dev-nav.ts`) and breadcrumb under its own `sidebarId`. The area has a search index of its own: `src/pages/dev/search-index.json.file.ts` writes it with `collectionSearchIndexFile()`, and `DevLayout` loads it through `docsLayout()`'s `searchIndex`, so the palette in the `/dev` header finds only developer pages and the docs header never does.
- Frontmatter requires `title`, `description`, `section` and `sources`: the repository paths the page describes, a directory ending in `/`. Keep them accurate: when the code a page lists changes, update the page. Diagrams are `mermaid` code fences.

## Configuration

- `eco.config.ts` wraps the app config in `withDocs(docs, config, { extensions, mdx, collections })`, which registers Ecopages JSX with the kit's MDX preset and the content processor with the `docs` collection and the `dev` one, the sitemap and the default metadata. Do not register either yourself.
- Fenced code highlighting, the copy button and `CodeTabs` are the kit's ([Docs kit](/dev/docs-kit)). MDX strips up to two columns of indentation from each continuation line of a template literal, so indented `CodeTabs` code goes in a file under `src/snippets/` and the tab names it with `file`, a path from the repository root.
- `src/styles/tailwind.css` imports the kit's stylesheets (`@ecopages/docs-kit/css/index.css`) after radiant-ui's; `src/styles/components/site-header.css` restyles the kit's header to the site's (solid bar, larger wordmark, no text links in the docs shell).

## Styling

- `eco.config.ts` registers `lightningCssProcessorPlugin` with the Tailwind v4 preset and the opt-in `suffixNesting()` plugin, which expands the Sass-style `&--x` / `&__x` nesting the stylesheets use. Browser `targets` repeat the PostCSS preset's former autoprefixer default. Keep the stylesheets in plain CSS nesting plus Tailwind `@apply`; there is no PostCSS in this app.

## Navigation

- Add or edit `<section>/<slug>.mdx` (or `<section>/<group>/index.mdx` plus sibling `<section>/<group>/<page>.mdx` sub-pages) under `src/content/docs/` with frontmatter metadata.
- Reorder pages with the `order` field; reorder sections in `sections` (`src/docs.config.ts`).

## Page metadata

- Frontmatter requires `title`; `description` falls back to the site's. Each Page's `metadata` passes `url` and, on docs and developer pages, its `breadcrumbs`, which the kit's `DocsSeo` turns into canonical, Open Graph and BreadcrumbList JSON-LD on the app's `baseUrl`; the homepage adds its SoftwareApplication JSON-LD as `jsonLd`.
- The kit's `markdownTwinFile()` serves each docs page as Markdown at its pathname plus `.md`, read through Extraction; the page advertises it as `rel="alternate"`. Set `llms: false` to omit the twin, alternate link and `llms.txt` entry, and `search: false` to leave a page out of the search index.
- `llms.txt` is the kit's `llmsTxtFile()`, with `src/content/llms-preamble.md` under its summary and the Agent skill as an extra section; the skill is served by the kit's `agentSkillsIndexFile()` and `agentSkillFiles()` at `/.well-known/agent-skills/index.json` and `/.well-known/agent-skills/building-with-ecopages/SKILL.md`. `eco.config.ts` sets `baseUrl` from `ECOPAGES_BASE_URL`, or `https://ecopages.app`, and absolute links use it.
- Sitemap is opt-in in core; `withDocs()` enables it (`extraUrls`: the kit's `/llms.txt`; `exclude`: `/404`, `/500`). `/sitemap.xml` is not served by `ecopages dev`.

## Routing

- The catch-all page is the kit's `docsPage(docs, content, server, { layout: siteLayout, title })`: it finds the entry by its slug, forwards `getEntryDependencies(slug)` and lazy-loads the MDX through `getComponent(slug)`.

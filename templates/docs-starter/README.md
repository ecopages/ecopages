# Docs starter template

An Ecopages docs site on `@ecopages/docs-kit` and `@ecopages/content-processor`: frontmatter-driven MDX and a catch-all docs Page. The header, sidebar layout, colour-scheme toggle and code tabs are the kit's layouts, built on `@ecopages/radiant-ui`. Fenced MDX code blocks are highlighted at build time with `@pierre/highlights` (see [Syntax highlighting](#syntax-highlighting)) and include a Copy button; headings get ids at build time so `#fragment` links resolve before any script runs.

## Agent skills

[AGENTS.md](./AGENTS.md). Packs in this template:

- [Building with Ecopages](.agents/skills/ecopages/SKILL.md) ([hosted](https://ecopages.app/skill/SKILL.md))
- [Building with Radiant UI](.agents/skills/radiant-ui/SKILL.md) ([hosted](https://radiant-ui.ecopages.app/skill/SKILL.md))
- [Radiant reactive hosts](.agents/skills/radiant/SKILL.md) ([hosted](https://radiant.ecopages.app/skill/SKILL.md))

Index: [`.agents/README.md`](.agents/README.md). Those packs describe the framework. Generated docs for _this_ site are `/llms.txt` and `/docs/<section>/<slug>.md` (see [LLM exports](#llm-exports)).

## Structure

- `src/content/docs/**` — MDX with YAML frontmatter (`title`, `description`, `order`, optional `llms` and `search`)
- `src/content/docs.ts` — frontmatter schema, section order, icons, and sort helpers
- `src/content-nav.ts` — sidebar navigation from `ecopages:content/docs`
- `src/docs.config.ts` — `defineDocs()`: the site's title, logo and header links, the docs collection, sections and features. It loads no build tooling, so `eco.config.ts`, the route files, the layouts and the Pages import it, and Pages build their links with `docs.urls`
- `src/content/llms-preamble.md` — the text under the `llms.txt` summary
- `src/site.ts` — `SITE_NAME` and `SITE_DESCRIPTION`, the site's name and summary for the default metadata and `llms.txt`
- `src/lib/docs/` — catch-all slug helpers, SEO helpers, and `home-code.ts`, the homepage code samples that `home-code.test.ts` checks against the real files
- `src/layouts/` — `BaseLayout` and `DocsLayout`, which wrap the kit's layouts with this site's `docs`, sidebar, search palette and Copy for LLM, and the Browser Scripts they declare: `site.script.ts` (router, code copy and `<docs-search>`) and the elements scripts, which register the kit's and radiant-ui's custom elements on the server and in the browser
- `src/includes/html.tsx` — the Html shell, which runs the kit's colour-scheme boot script before first paint
- `src/pages/index.tsx` — homepage: a hero with code tabs showing how the site is built, then links into the docs set
- `src/pages/docs/[...slug]/index.tsx` — catch-all route using `entries` and `getComponent`
- `src/styles/components/prose.css` — markdown typography (skips `.unstyled`; tables scroll with `overflow-x: auto`)
- `src/styles/tailwind.css` — imports radiant-ui's styles and then the kit's: `@ecopages/docs-kit/css/*.css` for the layouts, the header, the toggle, code tabs and the copy button
- `src/styles/vendor/shiki.css` — code figure chrome, line-number gutter and copy-button placement; `@ecopages/docs-kit/css/copy-button.css` draws the copy and copied states
- `src/styles/fonts.css` and `scripts/copy-font-assets.ts` — IBM Plex, copied from the Fontsource packages into `src/public/assets/fonts` before `dev`, `build` and `preview`
- `.agents/skills` — Ecopages, Radiant, and Radiant UI skill packs

## Configuration

- Register `contentProcessorPlugin()` from `@ecopages/content-processor/plugin` in `eco.config.ts`.
- Fenced code highlighting, heading ids and copy buttons come from `docsMdx(docs)` in `eco.config.ts`. `docsMdx(docs, { remarkPlugins })` adds remark plugins after GFM, before Mermaid; they also shape the Markdown twin, so pass the same list to `markdownTwinFile(docs, entries, { remarkPlugins })`, and give a plugin that only changes how a page looks to `presentationRemarkPlugins`. `rehypePlugins` run after the built-in ones.
- Edit `src/public/favicon/site.webmanifest` (`name`, `short_name`) and `SITE_NAME` and `SITE_DESCRIPTION` in `src/site.ts` for your site. The manifest ships as "Docs starter".
- Add pages as `<section>/<slug>.mdx` with frontmatter; reorder pages with `order` and sections with `DOCS_SECTION_ORDER` (sidebar) and the key order of `DOCS_SECTION_CONFIG` (`llms.txt`).
- Import each JSX component directly in the MDX document that uses it. Use `class="unstyled"` on alerts and other chrome so prose styles do not restyle them.

## Docs chrome

The kit's layouts render the header from `docs.site` in `src/docs.config.ts`: the logo and title, the header links, the social links and the colour-scheme toggle. Links go through `docs.urls.href()`, so they follow the app's `basePath`.

- `RuiSidebar` — section groups from `docsNav`
- `RuiToc` — `h2` / `h3` on the current page
- `RuiBreadcrumb` — resolved server-side from `docsNav` and passed into the docs layout
- Colour-scheme toggle — system / light / dark, persisted in `localStorage` by radiant-ui's `ColorSchemeController`
- Code block Copy buttons — handled by `registerCodeCopy()` from `@ecopages/docs-kit/components`, called in `src/layouts/site.script.ts`. The visible text reads Copy, then Copied or Try again for 1.2 s; the accessible name stays "Copy code". The result is announced through the visually hidden `role="status"` region that the kit's layouts render at the end of `<body>`, so it is present on every page after browser-router navigation
- Search — the kit's `DocsSearchPalette` in the header's `search` slot: `<docs-search>` from `@ecopages/docs-kit/search/docs-search` around a `RuiCommandPalette`; Cmd or Ctrl plus K opens it. `src/pages/search-index.json.file.ts` writes the index with `searchIndexFile(docs, entries)`, one result per heading section; the palette fetches it from `docs.urls.searchIndex()` on the first search, so a static host serves search with no server, under the app's `basePath` too. Set `search: false` in a page's frontmatter to leave it out
- `CopyForLlm` — fetches the current page's Markdown twin, from `docs.urls.markdownTwin(entry)`; absent for `llms: false` (see LLM exports)
- Previous / next pagination across the flattened docs set, rendered on the server

### Code tabs

`CodeTabs` (`@ecopages/docs-kit/code-tabs`) renders tabs of highlighted code with a Copy button. Pass inline `{ id, label, code }` tabs from a Page or an MDX file; the server highlights them with the same themes as fenced blocks. Its tabs appear in the Markdown twin as one fenced block each, through the kit's built-in rule.

### Diagrams (optional)

Mermaid diagrams render at build time with [Pele](https://www.npmjs.com/package/pele) and are off by default. To turn them on, set the feature and import the stylesheet:

```ts
// src/docs.config.ts
features: { mermaid: true, markdownTwin: true, llmsTxt: { ... } },
```

```css
/* src/styles/tailwind.css */
@import './components/diagram.css';
```

A fence labelled `mermaid` then becomes inline SVG that follows the light and dark theme. An invalid diagram fails the build with its file and line.

## LLM exports

This template publishes an agent index; it is not a hosted API.

| Surface                     | Role                                                         |
| --------------------------- | ------------------------------------------------------------ |
| `/llms.txt`                 | Index only: site name, summary, how to read, section links   |
| `/docs/<section>/<slug>.md` | One exported page as Markdown, without imports or JSX        |
| HTML `rel="alternate"`      | Advertises the twin URL from `docs.urls.markdownTwin(entry)` |

`src/pages/llms.txt.file.ts` and `src/pages/docs/[...slug].md.file.ts` are Generated Files from `llmsTxtFile()` and `markdownTwinFile()` (`@ecopages/docs-kit/files`): they serve the index and each Markdown twin in development and emit them during `ecopages build`. The twin is the page's MDX read into Markdown: imports dropped, alerts as blockquotes, code tabs as fenced blocks. Set `llms: false` to omit a twin, its index entry, and its alternate link on the HTML Page.

The `llms.txt` title and summary are `SITE_NAME` and `SITE_DESCRIPTION` from `src/site.ts`, which `eco.config.ts` also uses as the default metadata, and the text under them is `src/content/llms-preamble.md`. Absolute links in `llms.txt`, canonical URLs and the Markdown alternate use the app's `baseUrl`. Set `baseUrl` in `eco.config.ts` or `ECOPAGES_BASE_URL` to your site's origin; without either, `ecopages dev` uses the origin it listens on and `ecopages build` uses `http://localhost:3000`.

`sitemap: { enabled: true, extraUrls: docs.sitemap.extraUrls }`, which holds `/llms.txt`, writes `sitemap.xml` during `ecopages build` / `preview` only. `ecopages dev` does not serve it.

## Commands

```bash
pnpm install
pnpm dev
pnpm build
pnpm test
```

Open `/` for the homepage and `/docs/getting-started/introduction` for the first docs page.

## Full docs app

See `apps/docs` for the production docs app: more sections and code tabs.

## Syntax highlighting

Highlighting happens at build time, in Node, with [`@pierre/highlights`](https://www.npmjs.com/package/@pierre/highlights): a WebAssembly highlighter with the VS Code Light+ and Dark+ themes. It runs in any Node with WebAssembly support (the package declares no `engines`) and no highlighter reaches the browser.

- `rehypePierreCode` from `@ecopages/docs-kit/mdx` is the code rehype plugin. Each fence becomes `figure[data-rehype-pretty-code-figure] > pre > code > span[data-line]` plus a sibling Copy button whose `data-rehype-pretty-copy` holds the exact source and which carries two inline SVG icons (`COPY_ICON_SHAPES` from `@ecopages/docs-kit/components`, shared with `CodeTabs`). A fence with an unknown language, or none, renders as plain text.
- Add `showLineNumbers` to a fence's opening line to draw a line-number gutter. The numbers are a CSS counter, so selecting or copying code never includes them.
- `registerCodeCopy()` is one delegated click handler. It sets `data-copy-state` (`copied` or `error`) on the button for 1.2 s and writes the result into the polite live region that the kit's layouts render. The animation in `copy-button.css` is off under `prefers-reduced-motion`.
- Colors are the `--shiki-light` and `--shiki-dark` custom properties that `src/styles/vendor/shiki.css` selects; the kit's highlighter sets them.

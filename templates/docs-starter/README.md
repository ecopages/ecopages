# Docs starter template

An Ecopages docs site on `@ecopages/docs-kit` and `@ecopages/content-processor`: frontmatter-driven MDX and a one-line catch-all docs Page. The Html head, header, sidebar layout, colour-scheme toggle, code tabs, Copy for LLM, search and error pages are the kit's, built on `@ecopages/radiant-ui`. Fenced MDX code blocks are highlighted at build time with `@pierre/highlights` (see [Syntax highlighting](#syntax-highlighting)) and include a Copy button; headings get ids at build time so `#fragment` links resolve before any script runs.

## Agent skills

[AGENTS.md](./AGENTS.md). Packs in this template:

- [Building with Ecopages](.agents/skills/ecopages/SKILL.md) ([hosted](https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md))
- [Building with Radiant UI](.agents/skills/radiant-ui/SKILL.md) ([hosted](https://radiant-ui.ecopages.app/skill/SKILL.md))
- [Radiant reactive hosts](.agents/skills/radiant/SKILL.md) ([hosted](https://radiant.ecopages.app/skill/SKILL.md))

Index: [`.agents/README.md`](.agents/README.md). Those packs describe the framework. Generated docs for _this_ site are `/llms.txt` and `/docs/<section>/<slug>.md` (see [LLM exports](#llm-exports)).

## Structure

- `src/content/docs/**` — MDX with YAML frontmatter (`title`, `description`, `order`, optional `llms` and `search`)
- `src/docs.config.ts` — `defineDocs()`: the site's title, description, logo, header links and icons, the sections with their icons, and the features. It loads no build tooling, so `eco.config.ts`, the Html, the route files and the Pages import it, and Pages build their links with `docs.urls`
- `src/content/section-icons.tsx` — the sidebar's section icons
- `src/content/llms-preamble.md` — the text under the `llms.txt` summary
- `eco.config.ts` — `withDocs(docs, { processors })`: the kit registers the Ecopages JSX Integration with its MDX preset, the content processor, the sitemap and the default metadata; the site adds its Tailwind processor
- `src/includes/html.tsx` — the Html shell: the kit's `DocsHtml` and colour-scheme boot script, and two scripts named by package, `@ecopages/docs-kit/elements` (`ssr: true`, the kit's elements) and `@ecopages/docs-kit/client` (the router, the copy buttons and search)
- `src/pages/index.tsx` — homepage: a hero with code tabs showing how the site is built, then links into the docs set, in the kit's `docsBaseLayout(docs)`
- `src/pages/docs/[...slug]/index.tsx` — the catch-all docs route, `eco.page(docsPage(docs, content, server))`
- `src/pages/404.tsx` and `500.tsx` — `eco.page(docsErrorPage(docs, content))`
- `src/pages/llms.txt.file.ts`, `src/pages/docs/[...slug].md.file.ts`, `src/pages/404.md.file.ts`, `src/pages/index.md.file.ts` and `src/pages/search-index.json.file.ts` — the Generated Files: `llms.txt`, the Markdown twins, the Markdown not-found page, the home twin `/index.md` and the search index
- `src/pages/about.tsx`, `src/pages/contact.tsx` and `src/pages/privacy.tsx` — starting points for the trust pages an agent-readiness scanner looks for. Replace their text with what is true of your project, and set `site.organization` in `docs.config.ts` to match
- `src/lib/docs/home-code.ts` — the homepage code samples, which `home-code.test.ts` checks against the real files
- `src/styles/components/prose.css` — markdown typography (skips `.unstyled`; the kit puts each Markdown table in `.docs-table-scroll`, which scrolls; give a JSX `<table>` one of its own)
- `src/styles/tailwind.css` — imports radiant-ui's styles and then the kit's, `@ecopages/docs-kit/css/index.css`
- `src/styles/theme.css` — fonts and semantic color aliases
- `src/styles/fonts.css` and `scripts/copy-font-assets.ts` — IBM Plex, copied from the Fontsource packages into `src/public/assets/fonts` before `dev`, `build` and `preview`
- `.agents/skills` — Ecopages, Radiant, and Radiant UI skill packs

## Configuration

- Fenced code highlighting, heading ids and copy buttons come from the kit's MDX preset, which `withDocs()` registers. `withDocs(docs, config, { mdx: { remarkPlugins } })` adds remark plugins after GFM, before Mermaid; they also shape the Markdown twin, so pass the same list to `markdownTwinFile(docs, entries, { remarkPlugins })`, and give a plugin that only changes how a page looks to `presentationRemarkPlugins`. `rehypePlugins` run after the built-in ones.
- Edit `src/public/favicon/site.webmanifest` (`name`, `short_name`) and `site` in `src/docs.config.ts` for your site. The manifest ships as "Docs starter".
- Add pages as `<section>/<slug>.mdx` with frontmatter; reorder pages with `order` and sections with the key order of `sections` in `src/docs.config.ts`. A page must sit in a section folder.
- To add frontmatter fields, pass a `collection.schema` with only your fields; the kit merges it with its own.
- Import each JSX component directly in the MDX document that uses it. Use `class="unstyled"` on alerts and other chrome so prose styles do not restyle them.

## Docs chrome

The kit's layouts render the header from `docs.site` in `src/docs.config.ts`: the logo and title, the header links, the social links and the colour-scheme toggle. Links go through `docs.urls.href()`, so they follow the app's `basePath`.

- `RuiSidebar` — section groups from `docs.nav(entries)`
- `RuiToc` — `h2` / `h3` on the current page
- `RuiBreadcrumb` — resolved server-side from the sidebar
- Colour-scheme toggle — system / light / dark, persisted in `localStorage` by radiant-ui's `ColorSchemeController`
- Code block Copy buttons — handled by `registerCodeCopy()` from `@ecopages/docs-kit/components`, started by the `@ecopages/docs-kit/client` script in `src/includes/html.tsx`. The button's icon shows the result for 1.2 s; the accessible name stays "Copy code". The result is announced through the visually hidden `role="status"` region that the kit's layouts render at the end of `<body>`, so it is present on every page after browser-router navigation
- Search — the kit's `DocsSearchPalette` in the header: `<docs-search>` around a `RuiCommandPalette`; Cmd or Ctrl plus K opens it. `src/pages/search-index.json.file.ts` writes the index with `searchIndexFile(docs, entries)`, one result per heading section; the palette fetches it from `docs.urls.searchIndex()` on the first search, so a static host serves search with no server, under the app's `basePath` too. Set `search: false` in a page's frontmatter to leave it out
- Copy for LLM — fetches the current page's Markdown twin, from `docs.urls.markdownTwin(entry)`; absent for `llms: false` (see LLM exports)
- Previous / next pagination across the flattened docs set, rendered on the server

### Code tabs

`CodeTabs` (`@ecopages/docs-kit/code-tabs`) renders tabs of highlighted code with a Copy button. Pass inline `{ id, label, code }` tabs from a Page or an MDX file; the server highlights them with the same themes as fenced blocks. Its tabs appear in the Markdown twin as one fenced block each, through the kit's built-in rule.

### Diagrams (optional)

Mermaid diagrams render at build time with [Pele](https://www.npmjs.com/package/pele) and are off by default. To turn them on, set the feature; the kit's stylesheet already styles them:

```ts
// src/docs.config.ts
features: { mermaid: true, llmsTxt: { ... } },
```

A fence labelled `mermaid` then becomes inline SVG that follows the light and dark theme. An invalid diagram fails the build with its file and line.

## LLM exports

This template publishes an agent index; it is not a hosted API.

| Surface                     | Role                                                         |
| --------------------------- | ------------------------------------------------------------ |
| `/llms.txt`                 | Index only: site name, summary, how to read, section links   |
| `/docs/<section>/<slug>.md` | One exported page as Markdown, without imports or JSX        |
| HTML `rel="alternate"`      | Advertises the twin URL from `docs.urls.markdownTwin(entry)` |

`src/pages/llms.txt.file.ts` and `src/pages/docs/[...slug].md.file.ts` are Generated Files from `llmsTxtFile()` and `markdownTwinFile()` (`@ecopages/docs-kit/files`): they serve the index and each Markdown twin in development and emit them during `ecopages build`. The twin is the page's MDX read into Markdown: imports dropped, alerts as blockquotes, code tabs as fenced blocks. Set `llms: false` to omit a twin, its index entry, and its alternate link on the HTML Page. `src/pages/404.md.file.ts` (`notFoundTwinFile()`) writes `/404.md`, which `ecopages dev` and `ecopages start` send, with status 404, to an agent that asks for Markdown at a missing URL. Keep that route file while `features.notFoundTwin` is on: the build fails without it. `src/pages/index.md.file.ts` (`homeTwinFile()`) writes `/index.md` the same way, under `features.homeTwin`. A static host serves `/404.md` and the twins as files but does not negotiate; see [Agent readiness](https://ecopages.app/docs/ecosystem/agent-readiness).

The `llms.txt` title and summary are the site's `title` and `description` from `src/docs.config.ts`, which `withDocs()` also uses as the default metadata, and the text under them is `src/content/llms-preamble.md`. Absolute links in `llms.txt`, canonical URLs and the Markdown alternate use the app's `baseUrl`. Set `baseUrl` in `eco.config.ts` or `ECOPAGES_BASE_URL` to your site's origin; without either, `ecopages dev` uses the origin it listens on and `ecopages build` uses `http://localhost:3000`.

`withDocs()` turns on the sitemap, with `/llms.txt`, written during `ecopages build` / `preview` only. `ecopages dev` does not serve it.

## Commands

```bash
pnpm install
pnpm dev
pnpm build
pnpm test
```

Open `/` for the homepage and `/docs/getting-started/introduction/` for the first docs page.

## Full docs app

See [`apps/docs`](https://github.com/ecopages/ecopages/tree/main/apps/docs) for the production docs app: more sections and code tabs.

## Syntax highlighting

Highlighting happens at build time, in Node, with [`@pierre/highlights`](https://www.npmjs.com/package/@pierre/highlights): a WebAssembly highlighter with the VS Code Light+ and Dark+ themes. It runs in any Node with WebAssembly support (the package declares no `engines`) and no highlighter reaches the browser.

- `rehypePierreCode` from `@ecopages/docs-kit/mdx` is the code rehype plugin. Each fence becomes `figure[data-rehype-pretty-code-figure] > pre > code > span[data-line]` plus a sibling Copy button whose `data-rehype-pretty-copy` holds the exact source and which carries two inline SVG icons (`COPY_ICON_SHAPES` from `@ecopages/docs-kit/components`, shared with `CodeTabs`). A fence with an unknown language, or none, renders as plain text.
- Add `showLineNumbers` to a fence's opening line to draw a line-number gutter. The numbers are a CSS counter, so selecting or copying code never includes them.
- `registerCodeCopy()` is one delegated click handler. It sets `data-copy-state` (`copied` or `error`) on the button for 1.2 s and writes the result into the polite live region that the kit's layouts render. The animation in `copy-button.css` is off under `prefers-reduced-motion`.
- Colors are the `--shiki-light` and `--shiki-dark` custom properties that the kit's `css/shiki.css` selects; the kit's highlighter sets them.

# @ecopages/docs-kit

The shared parts of an Ecopages documentation site: the MDX preset, the docs content collection, a Markdown twin of every page, `llms.txt`, a Markdown not-found page, search that needs no server, and the docs shell (the Html head, the header, the sidebar layout, the colour-scheme toggle, code tabs, Copy for LLM, the search palette, the docs Page and the error pages). The `docs-starter` template and the Ecopages docs site are built on it.

## Installation

```bash
pnpm add @ecopages/docs-kit @ecopages/core @ecopages/content-processor @ecopages/mdx @ecopages/ecopages-jsx @ecopages/jsx @ecopages/radiant @ecopages/radiant-ui @ecopages/browser-router @mdx-js/mdx
```

`@ecopages/ecopages-jsx` and `@ecopages/jsx` are peer dependencies. `@ecopages/radiant`, `@ecopages/radiant-ui` (0.8.7 or later) and `@ecopages/browser-router` are optional peers: the layouts, the Pages, the elements and the search palette need them, and `@ecopages/docs-kit/client` starts the browser router, so it needs `@ecopages/browser-router`. The config and the MDX preset need none of them.

## Usage

Describe the site once, in `src/docs.config.ts`. The module loads no build tooling, so `eco.config.ts`, the Html, the route files and the Pages all import it:

```ts
// src/docs.config.ts
import { defineDocs } from '@ecopages/docs-kit/config';

export const docs = defineDocs({
	site: {
		title: 'Example',
		description: 'Example is a tool for examples.',
		logo: { light: '/logo-light.svg', dark: '/logo-dark.svg', alt: '' },
		nav: [{ label: 'Docs', href: '/docs/getting-started/introduction' }],
		social: [{ label: 'GitHub repository', href: 'https://github.com/example/example', icon: 'github' }],
	},
	sections: { 'getting-started': { title: 'Getting Started' }, guides: { title: 'Guides' } },
	features: { llmsTxt: { preambleFile: 'content/llms-preamble.md' } },
});
```

Docs pages are served under `/docs` unless `root` says otherwise (`'/wiki'`, or `'/'` for the site root), with the route files under the same path; `labels` replaces the kit's wording, such as the Docs breadcrumb and the search placeholder. The collection defaults to `docs` in `content/docs`, with the kit's frontmatter (`title`, and the optional `description`, `order`, `llms`, `search` and `badge`); a `collection.schema` adds fields of your own. `badge: experimental` shows a page badge in the sidebar, above the article, in search results and in `llms.txt`; `badges` adds badges to the kit's `experimental` and `deprecated`, replaces them or removes them. The Markdown twin, `llms.txt`, the not-found twin `/404.md`, search and heading anchors are on unless set to `false`; Mermaid and the home twin `/index.md` are off unless `true`. A site is agent-readable by default: twins, `llms.txt`, a Markdown 404, canonical and Open Graph metadata, JSON-LD and the `is-agentic-site-type` meta tag; `ecopages start` answers a request that prefers Markdown at `/`, at a page and at a missing path, and a static host serves the same files without negotiating. Organization JSON-LD (name, email, telephone, address, contact point), trust links (`site.organization`, `site.trust`) and agent skills (`features.agentSkills`) are opt-in, since their content is yours. `features.versions` keeps snapshots of earlier releases beside the current docs: a build run with `ECOPAGES_DOCS_VERSION` set is served under `<basePath>/<id>`, `noindex` and canonical to the current docs, with a version picker and an outdated-version banner fed by `versions.json`.

Wrap the app config in `withDocs()`, from the build-only `@ecopages/docs-kit/app`. It registers the Ecopages JSX Integration with the kit's MDX preset and the content processor, turns on the sitemap and takes `defaultMetadata` from `site`:

```ts
// eco.config.ts
import { defineConfig } from '@ecopages/core/config';
import { withDocs } from '@ecopages/docs-kit/app';
import { docs } from './src/docs.config';

export default defineConfig(withDocs(docs, { baseUrl: 'https://docs.example.com' }));
```

The Html renders `DocsHtml` and names two Browser Scripts by package specifier, `@ecopages/docs-kit/elements` (with `ssr: true`) and `@ecopages/docs-kit/client`:

```tsx
// src/includes/html.tsx
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DocsHtml, docsColorSchemeBootScript } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';

export default eco.html<JsxRenderable>({
	dependencies: {
		stylesheets: ['../styles/tailwind.css'],
		scripts: [
			{ content: docsColorSchemeBootScript(docs) },
			{ src: '@ecopages/docs-kit/elements', ssr: true },
			'@ecopages/docs-kit/client',
		],
	},
	render: (props) => <DocsHtml docs={docs} {...props} />,
});
```

`docsColorSchemeBootScript(docs)` and the theme toggle read the `colorScheme` option (`storageKey`, `classes`, `attribute`, `queryKey`), so they save and mark the scheme alike. The site's stylesheet imports `@ecopages/docs-kit/css/index.css` after radiant-ui's styles. The docs route and the error pages are one line each:

```tsx
// src/pages/docs/[...slug]/index.tsx
import { eco } from '@ecopages/core';
import { docsPage } from '@ecopages/docs-kit/page';
import * as content from 'ecopages:content/docs';
import * as server from 'ecopages:content/docs/server';
import { docs } from '@/docs.config';

export default eco.page(docsPage(docs, content, server));
```

```tsx
// src/pages/404.tsx
export default eco.page(docsErrorPage(docs, content));
```

Each feature that writes a file has a Generated File route, with the factories of the build-only `@ecopages/docs-kit/files`; the build fails, naming the file, when one is missing:

```ts
// src/pages/llms.txt.file.ts
export default llmsTxtFile(docs, entries);
// src/pages/docs/[...slug].md.file.ts
export default markdownTwinFile(docs, entries);
// src/pages/search-index.json.file.ts
export default searchIndexFile(docs, entries);
// src/pages/404.md.file.ts
export default notFoundTwinFile(docs, entries);
// src/pages/index.md.file.ts, with features.homeTwin on
export default homeTwinFile(docs, entries);
```

`ecopages start` answers a request that prefers `text/markdown` with the page's twin, `/` with `/index.md`, or a missing path with `/404.md` at status 404. A static host serves the same files but does not negotiate: agents reach the twins through each page's `<link rel="alternate" type="text/markdown">`, `llms.txt` and the `.md` URLs. `404.md.file.ts` is required while `features.notFoundTwin` is on, as it is by default, and `index.md.file.ts` when you turn `features.homeTwin` on.

A Page outside the docs uses `docsBaseLayout(docs)`, and `docs.nav(entries)` gives it the sidebar's links. `docsLayout(docs, { nav, sidebarId, crumbs, searchIndex })` builds the docs layout for a second collection, with a nav from `buildDocsNav()` and, through `searchIndex`, the index `collectionSearchIndexFile()` writes for it.

## Package exports

Start-safe entries load no build tooling, so Pages and a production start may import them. Build-only entries load the MDX tooling. Compiled entries are start-safe too: JavaScript the kit compiles from its JSX into `lib/` when it is installed and before it is published, which Node loads as is.

| Import                                  | Loads                                                                                                                                                                                                                                  |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@ecopages/docs-kit/config`             | Start-safe. `defineDocs()`, its option types, `docsFrontmatterSchema`, `createDocsFrontmatterSchema()`, `DocsFrontmatter`, `DEFAULT_DOCS_BADGES`, `DEFAULT_DOCS_LABELS`, `isDocsLanding()`, `docsEntryPath()` and the component rules. |
| `@ecopages/docs-kit/app`                | Build-only. `withDocs()`, for `eco.config.ts`.                                                                                                                                                                                         |
| `@ecopages/docs-kit/page`               | Compiled. `docsPage()` and `docsErrorPage()`.                                                                                                                                                                                          |
| `@ecopages/docs-kit/layouts`            | Compiled. `DocsHtml`, `DocsHead`, `DocsSeo`, `docsBaseLayout()`, `docsLayout()`, their components, `CopyForLlm`, `DocsErrorView` and `docsColorSchemeBootScript()`.                                                                    |
| `@ecopages/docs-kit/code-tabs`          | Compiled. `CodeTabs`, highlighted on the server.                                                                                                                                                                                       |
| `@ecopages/docs-kit/elements`           | Compiled. Registers every custom element the kit renders, for an SSR Browser Script.                                                                                                                                                   |
| `@ecopages/docs-kit/client`             | Compiled, browser only. The client router, the copy buttons and `<docs-search>`.                                                                                                                                                       |
| `@ecopages/docs-kit/highlight`          | Start-safe. `highlightToHtml()`, `highlightCode()`, `resolveLanguage()`, `tokenStyle()`, `inferCodeLang()`.                                                                                                                            |
| `@ecopages/docs-kit/components`         | Start-safe. `buildDocsNav()`, `buildDocsCrumbs()`, `breadcrumbListJsonLd()`, `findAdjacentNavItems()`, `registerCodeCopy()`, `registerHeadingAnchors()`.                                                                               |
| `@ecopages/docs-kit/search`             | Start-safe. The Search record, hit and provider types, `searchHitHref()` and `toPaletteItems()`.                                                                                                                                       |
| `@ecopages/docs-kit/search/minisearch`  | Start-safe. `miniSearchProvider`, which writes and loads the index.                                                                                                                                                                    |
| `@ecopages/docs-kit/search/docs-search` | Browser only. `<docs-search>`, defined on import.                                                                                                                                                                                      |
| `@ecopages/docs-kit/mdx`                | Build-only. `docsMdx()` and the remark and rehype plugins of the preset.                                                                                                                                                               |
| `@ecopages/docs-kit/files`              | Build-only. `llmsTxtFile()`, `markdownTwinFile()`, `notFoundTwinFile()`, `homeTwinFile()`, `searchIndexFile()`, `collectionSearchIndexFile()`, `agentSkillsIndexFile()` and `agentSkillFiles()`, for Generated Files.                  |
| `@ecopages/docs-kit/extract`            | Build-only. `extractDoc()`.                                                                                                                                                                                                            |
| `@ecopages/docs-kit/fonts`              | `copyFontAssets()`, for a script that copies font files into `public/`.                                                                                                                                                                |
| `@ecopages/docs-kit/css/*`              | `index.css`, every kit stylesheet, for the site's stylesheet.                                                                                                                                                                          |

The [Docs kit guide](https://ecopages.app/docs/ecosystem/docs-kit) covers the options, the features, search, Extraction and the layouts' slots; [Agent readiness](https://ecopages.app/docs/ecosystem/agent-readiness) covers what agents get and how agents find Markdown on a static host.

## License

MIT

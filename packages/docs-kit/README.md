# @ecopages/docs-kit

The shared parts of an Ecopages documentation site: the MDX preset, the docs content collection, a Markdown twin of every page, `llms.txt`, search that needs no server, and the docs shell (the header, the sidebar layout, the colour-scheme toggle, code tabs and the search palette). The `docs-starter` template and the Ecopages docs site are built on it.

## Installation

```bash
pnpm add @ecopages/docs-kit @ecopages/core @ecopages/content-processor @ecopages/mdx @ecopages/ecopages-jsx @ecopages/jsx @ecopages/radiant @ecopages/radiant-ui @ecopages/browser-router @mdx-js/mdx zod
```

The examples below use the Ecopages JSX Integration, which needs `@ecopages/jsx` and `@ecopages/radiant`, and Zod for the frontmatter schema; any Standard Schema library works.

For the kit itself, `@ecopages/radiant`, `@ecopages/radiant-ui` (0.8.5 or later), `@ecopages/jsx` and `@ecopages/browser-router` are optional peers: the layouts, the elements, the search palette and the Extraction rules need them, the config and the MDX preset do not.

## Usage

Describe the site once, in `src/docs.config.ts`. The module loads no build tooling, so `eco.config.ts`, the route files and the Pages all import it:

```ts
// src/docs.config.ts
import { defineDocs } from '@ecopages/docs-kit/config';
import { z } from 'zod';

export const docs = defineDocs({
	site: {
		title: 'Example',
		logo: { light: '/logo-light.svg', dark: '/logo-dark.svg', alt: '' },
		nav: [{ label: 'Docs', href: '/docs/getting-started/introduction' }],
		social: [{ label: 'GitHub repository', href: 'https://github.com/example/example', icon: 'github' }],
	},
	collection: {
		contentDir: 'content/docs',
		schema: z.object({ title: z.string(), description: z.string(), llms: z.boolean().optional() }),
	},
	sections: { 'getting-started': { title: 'Getting Started' }, guides: { title: 'Guides' } },
	features: {
		markdownTwin: true,
		llmsTxt: {
			title: 'Example',
			summary: 'Example is a tool for examples.',
			preambleFile: 'content/llms-preamble.md',
		},
	},
});
```

`site` is what the header shows on every page: the title, an optional logo (one `src`, or a `light` and a `dark` image the header swaps with the colour scheme), text links and social links. `llms` must be in the schema for a page to opt out with `llms: false`, and `search` for `search: false`. `preambleFile` is a Markdown file relative to `srcDir`, the text `llms.txt` puts under its summary; it is read on every generation, so a dev edit shows on the next request.

Wire it into the app config. `docsMdx()` comes from the build-only `@ecopages/docs-kit/mdx`:

```ts
// eco.config.ts
import { defineConfig } from '@ecopages/core/config';
import { contentProcessorPlugin } from '@ecopages/content-processor/plugin';
import { docsMdx } from '@ecopages/docs-kit/mdx';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { docs } from './src/docs.config';

export default defineConfig({
	sitemap: { enabled: true, extraUrls: docs.sitemap.extraUrls },
	integrations: [ecopagesJsxPlugin({ mdx: docsMdx(docs) })],
	processors: [contentProcessorPlugin({ options: { collections: docs.collections } })],
});
```

`docsMdx(docs, { remarkPlugins, presentationRemarkPlugins, rehypePlugins })` adds the site's plugins after the kit's. `remarkPlugins` change what a page says, such as an include, so the twin needs them too: keep them in a build-only module and pass the same list to `markdownTwinFile()`. A plugin that only changes how a page looks goes in `presentationRemarkPlugins`.

Declare each feature's route as a Generated File, with the factories of the build-only `@ecopages/docs-kit/files`:

```ts
// src/pages/llms.txt.file.ts
import { llmsTxtFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default llmsTxtFile(docs, entries);
```

```ts
// src/pages/docs/[...slug].md.file.ts
import { markdownTwinFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default markdownTwinFile(docs, entries);
```

## Search

The search index is a Generated File too, built from every page's heading sections, without the pages that set `search: false`:

```ts
// src/pages/search-index.json.file.ts
import { searchIndexFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default searchIndexFile(docs, entries);
```

The browser searches it with `<docs-search>`, which wraps a `RuiCommandPalette` and fetches the index from `docs.urls.searchIndex()` on the first search. `DocsSearchPalette` from `@ecopages/docs-kit/layouts` renders both, for the layouts' `search` slot (see [Layouts](#layouts)):

```tsx
<DocsLayout docs={docs} nav={docsNav} search={<DocsSearchPalette docs={docs} recentStorageKey="my-docs:search" />}>
```

A site with a second collection, such as a developer area at `/dev` with a sidebar of its own, adds its pages to the same index with `collections`. The kit does not own those pages' URLs or sections, so the site gives each page's Site Path and the section its results show:

```ts
export default searchIndexFile(docs, entries, {
	collections: [
		{
			name: 'dev',
			pages: devEntries.map((entry) => ({ entry, path: `/dev/${entry.slug}`, section: 'Developers' })),
		},
	],
});
```

Import `@ecopages/radiant-ui/command-palette` from an SSR script and `@ecopages/docs-kit/search/docs-search` from a Browser Script without SSR. A server answers searches from the same file with `miniSearchProvider.load()` from `@ecopages/docs-kit/search/minisearch`.

Pages build their links with `docs.urls`. `page(entry)`, `markdownTwin(entry)`, which is `null` when a page has no twin, and `llmsTxt()` return Site Paths such as `/docs/guides/intro`, which do not depend on where the site is served. A link writes `href(path)`, which adds the app's `basePath`, and an absolute URL, such as one in `llms.txt`, is `absolute(path)`, on the app's `baseUrl`. `searchIndex()` is the URL `<docs-search>` fetches, under the `basePath`, and the index's records link under it too. Call `href()`, `absolute()` and `searchIndex()` while a Page renders, not at the top level of a module.

## Layouts

The kit ships the docs shell as compiled components, the way `@ecopages/radiant-ui` ships its own: the JSX is JavaScript, the browser parts are custom elements the site's script imports, and the styles are plain CSS files the site's stylesheet imports. No kit module imports CSS or declares a script.

Wrap the kit's layouts in Layouts of the site's own, which pass `docs` and declare the site's Browser Scripts:

```tsx
// src/layouts/docs-layout.tsx
import { eco, type LayoutProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DocsLayout as KitDocsLayout } from '@ecopages/docs-kit/layouts';
import { docsNav } from '@/content-nav';
import { docs } from '@/docs.config';

export const DocsLayout = eco.layout<JsxRenderable, LayoutProps<JsxRenderable> & { currentPath?: string }>({
	dependencies: {
		scripts: ['./site.script.ts', { src: './docs-elements.script.ts', ssr: true }],
	},
	render: ({ children, currentPath }) => (
		<KitDocsLayout docs={docs} nav={docsNav} currentPath={currentPath}>
			{children}
		</KitDocsLayout>
	),
});
```

```ts
// src/layouts/site.script.ts
import { createRouter } from '@ecopages/browser-router/client';
import { registerCodeCopy, registerHeadingAnchors } from '@ecopages/docs-kit/components';
import '@ecopages/docs-kit/search/docs-search';

createRouter();
registerCodeCopy();
registerHeadingAnchors();
```

```ts
// src/layouts/docs-elements.script.ts, declared with `ssr: true` so the elements render on the server too
import '@ecopages/docs-kit/elements/code-tabs';
import '@ecopages/docs-kit/elements/docs-layout';
import '@ecopages/docs-kit/elements/theme-toggle';
import '@ecopages/radiant-ui/command-palette';
```

`BaseLayout` is the same for pages outside the docs, without the sidebar; its script needs `code-tabs` and `theme-toggle` only. Both layouts take the slots `header`, `logo`, `afterBrand` (after the home link, such as a version badge), `search` and `banner`; `DocsLayout` also takes `sidebarFooter`, `pageActions` and `afterArticle`, `crumbs` to replace the breadcrumb trail it builds from `nav`, such as one that starts with a home crumb (`buildDocsCrumbs(nav, path, { home })`), and a `sidebarId` for a second collection with its own sidebar:

```tsx
<KitDocsLayout docs={docs} nav={devNav} sidebarId="dev-sidebar" crumbs={devCrumbs(currentPath)} currentPath={currentPath}>
```

The header marks its text links `docs-site-header__link` and its icon links `docs-site-header__social`, so a site's stylesheet can restyle or hide one kind.

The Html shell applies the saved colour scheme before first paint:

```tsx
// src/includes/html.tsx
import { DOCS_COLOR_SCHEME_BOOT_SCRIPT } from '@ecopages/docs-kit/layouts';

const HtmlTemplate = eco.html<JsxRenderable>({
	dependencies: { scripts: [{ content: DOCS_COLOR_SCHEME_BOOT_SCRIPT }] },
	render: ({ children, metadata, headContent }) => (
		<html lang="en">
			<Head metadata={metadata}>{headContent}</Head>
			{children as 'safe'}
		</html>
	),
});
```

And the site's stylesheet imports the kit's styles after radiant-ui's:

```css
@import '@ecopages/radiant-ui/styles.css';
@import '@ecopages/docs-kit/css/copy-button.css';
@import '@ecopages/docs-kit/css/base-layout.css';
@import '@ecopages/docs-kit/css/site-header.css';
@import '@ecopages/docs-kit/css/theme-toggle.css';
@import '@ecopages/docs-kit/css/docs-layout.css';
@import '@ecopages/docs-kit/css/code-tabs.css';
@import '@ecopages/docs-kit/css/heading-anchor.css';
```

`CodeTabs` from `@ecopages/docs-kit/code-tabs` renders tabs of code that the server highlights, in a Page or an MDX file; the Markdown twin writes each tab as a fenced block with no rule of the site's.

## Features

All features are off unless set, except `headingAnchors`, which is on unless `false`. A feature that is off adds no plugin, sitemap URL or twin URL.

| Feature          | Adds                                                                                                                                                                                                                                                                                                                  |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markdownTwin`   | `/docs/<section>/<slug>.md` for every page without `llms: false`, served by `markdownTwinFile()`. With the feature off its route lists no path.                                                                                                                                                                       |
| `llmsTxt`        | `/llms.txt`, served by `llmsTxtFile()`, linking each page's twin or HTML page, and `/llms.txt` in the sitemap. `llmsTxtFile()` fails when the feature is off, since its route file then contradicts the config.                                                                                                       |
| `mermaid`        | A remark plugin that renders ` ```mermaid ` blocks to SVG with Pele at build. The SVG is inserted with `unsafeHtml` from `@ecopages/jsx`, so it needs the Ecopages JSX Integration, and the site styles it.                                                                                                           |
| `headingAnchors` | A link icon after each section heading with an id, shown on hover and keyboard focus and always on touch screens (`css/heading-anchor.css`). `registerHeadingAnchors()` makes a click copy the heading's URL, base path included, and set the address bar's hash; without it the icon is a plain link to the heading. |

## Package exports

Start-safe entries load no build tooling, so Pages and a production start may import them. Build-only entries load the MDX tooling. Compiled entries are start-safe too: JavaScript the kit compiles from its JSX into `lib/` when it is installed and before it is published, which Node loads as is.

| Import                                  | Loads                                                                                                                                                                                                                            |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@ecopages/docs-kit/config`             | Start-safe. `defineDocs()`, its option types, `DOCS_ROOT` and the component rules such as `codeTabsToMarkdown`.                                                                                                                  |
| `@ecopages/docs-kit/highlight`          | Start-safe. `highlightToHtml()`, `highlightCode()`, `resolveLanguage()`, `tokenStyle()`, `inferCodeLang()`, for components that highlight code at render.                                                                        |
| `@ecopages/docs-kit/components`         | Start-safe. `registerCodeCopy()` and `registerHeadingAnchors()` for a Browser Script, `buildDocsCrumbs()` and `breadcrumbListJsonLd()` for the breadcrumb and its JSON-LD, `findAdjacentNavItems()` for previous and next links. |
| `@ecopages/docs-kit/layouts`            | Compiled. `BaseLayout`, `DocsLayout`, `SiteHeader`, `DocsBreadcrumb`, `DocsPagination`, `ThemeToggle`, `DocsSearchPalette` and `DOCS_COLOR_SCHEME_BOOT_SCRIPT`.                                                                  |
| `@ecopages/docs-kit/code-tabs`          | Compiled. `CodeTabs`, highlighted on the server.                                                                                                                                                                                 |
| `@ecopages/docs-kit/elements/*`         | Compiled custom elements for a Browser Script: `theme-toggle`, `code-tabs`, and `docs-layout`, which registers the radiant-ui elements of the docs layout.                                                                       |
| `@ecopages/docs-kit/search`             | Start-safe. The Search record, hit and provider types, `searchHitHref()` and `toPaletteItems()`.                                                                                                                                 |
| `@ecopages/docs-kit/search/minisearch`  | Start-safe. `miniSearchProvider`, which writes and loads the index.                                                                                                                                                              |
| `@ecopages/docs-kit/search/docs-search` | Browser only. `<docs-search>`, defined on import.                                                                                                                                                                                |
| `@ecopages/docs-kit/mdx`                | Build-only. `docsMdx()` and the remark and rehype plugins of the preset.                                                                                                                                                         |
| `@ecopages/docs-kit/files`              | Build-only. `llmsTxtFile()`, `markdownTwinFile()` and `searchIndexFile()`, for Generated Files.                                                                                                                                  |
| `@ecopages/docs-kit/extract`            | Build-only. `extractDoc()`.                                                                                                                                                                                                      |
| `@ecopages/docs-kit/fonts`              | `copyFontAssets()`, for a script that copies font files into `public/`.                                                                                                                                                          |
| `@ecopages/docs-kit/css/*.css`          | Styles for the site's stylesheet: `copy-button`, `base-layout`, `site-header`, `theme-toggle`, `docs-layout`, `code-tabs` and `heading-anchor`.                                                                                  |

## Extraction

Extraction reads a page's MDX into Markdown and sections without rendering it; `extractDoc()` from `@ecopages/docs-kit/extract` runs it on a source. Imports are dropped, a Component with a rule becomes that rule's Markdown, and any other Component is reduced to its text. Rules match by import identity, the module and export name the page imports, and `extract.components` adds or replaces them. The Markdown twin is that Markdown. Each section's `id` is the id the rendered heading carries.

## License

MIT

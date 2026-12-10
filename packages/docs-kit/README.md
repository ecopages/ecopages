# @ecopages/docs-kit

The shared parts of an Ecopages documentation site: the MDX preset, the docs content collection, a Markdown twin of every page, `llms.txt`, search that needs no server, and the helpers of the docs chrome. The `docs-starter` template is built on it.

## Installation

```bash
pnpm add @ecopages/docs-kit @ecopages/core @ecopages/content-processor @ecopages/mdx @ecopages/ecopages-jsx @ecopages/jsx @ecopages/radiant @mdx-js/mdx zod
```

The examples below use the Ecopages JSX Integration, which needs `@ecopages/jsx` and `@ecopages/radiant`, and Zod for the frontmatter schema; any Standard Schema library works.

For the kit itself, `@ecopages/radiant` and `@ecopages/radiant-ui` (0.8.5 or later) are optional peers, for the components its helpers, Extraction rules and search palette target.

## Usage

Describe the site once, in `src/docs.config.ts`. The module loads no build tooling, so `eco.config.ts`, the route files and the Pages all import it:

```ts
// src/docs.config.ts
import { codeTabsToMarkdown, defineDocs } from '@ecopages/docs-kit/config';
import { z } from 'zod';

export const docs = defineDocs({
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
	extract: { components: { '@/components/code-tabs': { CodeTabs: codeTabsToMarkdown } } },
});
```

`llms` must be in the schema for a page to opt out with `llms: false`, and `search` for `search: false`. `preambleFile` is a Markdown file relative to `srcDir`, the text `llms.txt` puts under its summary; it is read on every generation, so a dev edit shows on the next request.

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

The browser searches it with `<docs-search>`, which wraps a `RuiCommandPalette` and fetches the index on the first search:

```tsx
<docs-search attr:index-url={docs.urls.searchIndex()} data-eco-persist="docs-search">
	<RuiCommandPalette label="Search docs" recentStorageKey="my-docs:search" />
</docs-search>
```

Import `@ecopages/radiant-ui/command-palette` from an SSR script and `@ecopages/docs-kit/search/docs-search` from a Browser Script without SSR. A server answers searches from the same file with `miniSearchProvider.load()` from `@ecopages/docs-kit/search/minisearch`.

Pages build their links with `docs.urls`: `page(entry)`, `markdownTwin(entry)`, which is `null` when a page has no twin, `searchIndex()`, and `absolute(pathname, appConfig.baseUrl)`. Absolute links, such as those in `llms.txt`, use the app's `baseUrl`.

## Features

All features are off unless set. A feature that is off adds no plugin, sitemap URL or twin URL.

| Feature        | Adds                                                                                                                                                                                                            |
| :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markdownTwin` | `/docs/<section>/<slug>.md` for every page without `llms: false`, served by `markdownTwinFile()`. With the feature off its route lists no path.                                                                 |
| `llmsTxt`      | `/llms.txt`, served by `llmsTxtFile()`, linking each page's twin or HTML page, and `/llms.txt` in the sitemap. `llmsTxtFile()` fails when the feature is off, since its route file then contradicts the config. |
| `mermaid`      | A remark plugin that renders ` ```mermaid ` blocks to SVG with Pele at build. The SVG is inserted with `unsafeHtml` from `@ecopages/jsx`, so it needs the Ecopages JSX Integration, and the site styles it.     |

## Package exports

Start-safe entries load no build tooling, so Pages and a production start may import them. Build-only entries load the MDX tooling.

| Import                                   | Loads                                                                                                                                                     |
| :--------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@ecopages/docs-kit/config`              | Start-safe. `defineDocs()`, its option types, `DOCS_ROOT` and the component rules such as `codeTabsToMarkdown`.                                           |
| `@ecopages/docs-kit/highlight`           | Start-safe. `highlightToHtml()`, `highlightCode()`, `resolveLanguage()`, `tokenStyle()`, `inferCodeLang()`, for components that highlight code at render. |
| `@ecopages/docs-kit/components`          | Start-safe. `registerCodeCopy()` for a Browser Script, `findAdjacentNavItems()` for previous and next links on the server.                                |
| `@ecopages/docs-kit/search`              | Start-safe. The Search record, hit and provider types, `searchHitHref()` and `toPaletteItems()`.                                                          |
| `@ecopages/docs-kit/search/minisearch`   | Start-safe. `miniSearchProvider`, which writes and loads the index.                                                                                       |
| `@ecopages/docs-kit/search/docs-search`  | Browser only. `<docs-search>`, defined on import.                                                                                                         |
| `@ecopages/docs-kit/mdx`                 | Build-only. `docsMdx()` and the remark and rehype plugins of the preset.                                                                                  |
| `@ecopages/docs-kit/files`               | Build-only. `llmsTxtFile()`, `markdownTwinFile()` and `searchIndexFile()`, for Generated Files.                                                           |
| `@ecopages/docs-kit/extract`             | Build-only. `extractDoc()`.                                                                                                                               |
| `@ecopages/docs-kit/fonts`               | `copyFontAssets()`, for a script that copies font files into `public/`.                                                                                   |
| `@ecopages/docs-kit/css/copy-button.css` | Styles for the copy button.                                                                                                                               |

## Extraction

Extraction reads a page's MDX into Markdown and sections without rendering it; `extractDoc()` from `@ecopages/docs-kit/extract` runs it on a source. Imports are dropped, a Component with a rule becomes that rule's Markdown, and any other Component is reduced to its text. Rules match by import identity, the module and export name the page imports, and `extract.components` adds or replaces them. The Markdown twin is that Markdown. Each section's `id` is the id the rendered heading carries.

## License

MIT

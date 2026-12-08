# @ecopages/docs-kit

The shared parts of an Ecopages documentation site: the MDX preset, the docs content collection, a Markdown twin of every page, `llms.txt`, and the helpers of the docs chrome. The `docs-starter` template is built on it.

## Installation

```bash
pnpm add @ecopages/docs-kit @ecopages/core @ecopages/content-processor @ecopages/mdx @ecopages/ecopages-jsx @mdx-js/mdx zod
```

The examples below use the Ecopages JSX Integration and Zod for the frontmatter schema; any Standard Schema library works.

`@ecopages/radiant` and `@ecopages/radiant-ui` are optional peers, for the components the kit's helpers and Extraction rules target.

## Usage

Call `defineDocs()` once, in a module that only `eco.config.ts` and the docs route files import:

```ts
// src/docs.config.ts
import { defineDocs } from '@ecopages/docs-kit/config';
import { codeTabsToMarkdown } from '@ecopages/docs-kit/extract';
import { z } from 'zod';

export const docs = defineDocs({
	collection: {
		contentDir: 'content/docs',
		schema: z.object({ title: z.string(), description: z.string(), llms: z.boolean().optional() }),
	},
	sections: { 'getting-started': { title: 'Getting Started' }, guides: { title: 'Guides' } },
	features: {
		markdownTwin: true,
		llmsTxt: { title: 'Example', summary: 'Example is a tool for examples.' },
	},
	extract: { components: { '@/components/code-tabs': { CodeTabs: codeTabsToMarkdown } } },
});
```

`llms` must be in the schema for a page to opt out with `llms: false`. `mdx.remarkPlugins` adds remark plugins that change what a page says, such as an include: they also run when a page is extracted. A plugin that only changes how a page looks goes in `mdx.presentationRemarkPlugins`, and rehype plugins in `mdx.rehypePlugins`.

Spread the result into the app config:

```ts
// eco.config.ts
import { defineConfig } from '@ecopages/core/config';
import { contentProcessorPlugin } from '@ecopages/content-processor/plugin';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { docs } from './src/docs.config';

export default defineConfig({
	sitemap: { enabled: true, extraUrls: docs.sitemap.extraUrls },
	integrations: [ecopagesJsxPlugin({ mdx: docs.mdx })],
	processors: [contentProcessorPlugin({ options: { collections: docs.collections } })],
});
```

Declare each feature's route as a Generated File. The route files import the config through the app's `@/` path alias:

```ts
// src/pages/llms.txt.file.ts
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default docs.files.llmsTxt(entries);
```

```ts
// src/pages/docs/[...slug].md.file.ts
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default docs.files.markdownTwin(entries);
```

Pages build their links with `createDocsUrls()` from `@ecopages/docs-kit/urls`, given the same `features`, since a Page must not import the module that calls `defineDocs()`: that module reaches the MDX parser, which a production start must not load.

Absolute links, such as those in `llms.txt`, use the app's `baseUrl`, which Generated Files and Pages read from `appConfig`.

## Features

All features are off unless set. A feature that is off adds no plugin, route or sitemap URL, and `docs.files` has no factory for it.

| Feature        | Adds                                                                                                                                                                                                        |
| :------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markdownTwin` | `docs.files.markdownTwin`: `/docs/<section>/<slug>.md` for every page without `llms: false`.                                                                                                                |
| `llmsTxt`      | `docs.files.llmsTxt`: `/llms.txt`, linking each page's twin or HTML page, and `/llms.txt` in the sitemap.                                                                                                   |
| `mermaid`      | A remark plugin that renders ` ```mermaid ` blocks to SVG with Pele at build. The SVG is inserted with `unsafeHtml` from `@ecopages/jsx`, so it needs the Ecopages JSX Integration, and the site styles it. |

## Package exports

| Import                                   | Purpose                                                                                                                             |
| :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| `@ecopages/docs-kit/config`              | `defineDocs()` and its option types.                                                                                                |
| `@ecopages/docs-kit/extract`             | `extractDoc()`, component rules such as `codeTabsToMarkdown`. Build and Generated Files only.                                       |
| `@ecopages/docs-kit/mdx`                 | The remark and rehype plugins of the preset, `highlightToHtml()`, `inferCodeLang()`.                                                |
| `@ecopages/docs-kit/urls`                | `createDocsUrls()`, safe for Pages and the server.                                                                                  |
| `@ecopages/docs-kit/components`          | Docs chrome helpers: `registerCodeCopy()` for a Browser Script, `findAdjacentNavItems()` for previous and next links on the server. |
| `@ecopages/docs-kit/fonts`               | `copyFontAssets()`, for a script that copies font files into `public/`.                                                             |
| `@ecopages/docs-kit/css/copy-button.css` | Styles for the copy button.                                                                                                         |

## Extraction

`docs.extract(entry, appConfig)` reads a page's MDX into Markdown and sections without rendering it. Imports are dropped, a Component with a rule becomes that rule's Markdown, and any other Component is reduced to its text. Rules match by import identity, the module and export name the page imports, and `extract.components` adds or replaces them. Each section's `id` is the id the rendered heading carries.

## License

MIT

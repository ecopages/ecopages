# @ecopages/docs-kit

The shared parts of an Ecopages documentation site: the MDX preset, the docs content collection, the docs layouts and pages, search that needs no server, and Markdown twins and `llms.txt` for agents. The Ecopages docs site is built on it.

To start a new site, use the template: `npx ecopages init my-docs --template docs-starter`. To add the kit to an app, follow the steps below.

## Installation

```bash
pnpm add @ecopages/docs-kit @ecopages/core @ecopages/content-processor @ecopages/mdx @ecopages/ecopages-jsx @ecopages/jsx @ecopages/radiant @ecopages/radiant-ui @ecopages/browser-router @mdx-js/mdx
```

All of these are peer dependencies; `@mdx-js/mdx` is one of `@ecopages/mdx`. `@ecopages/radiant`, `@ecopages/radiant-ui` (0.10) and `@ecopages/browser-router` are optional: only the kit's layouts, pages and browser scripts need them.

## Usage

Describe the site once, in `src/docs.config.ts`. The app config, the HTML template, the route files and the pages all import it:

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
});
```

Docs pages live in `src/content/docs/<section>/<slug>.mdx`, with a `title` in the front matter, and are served under `/docs`.

Wrap the app config in `withDocs()`. It registers the Ecopages JSX Integration with the kit's MDX preset and the content processor, so do not register them yourself:

```ts
// eco.config.ts
import { defineConfig } from '@ecopages/core/config';
import { withDocs } from '@ecopages/docs-kit/app';
import { docs } from './src/docs.config';

export default defineConfig(withDocs(docs, { baseUrl: 'https://docs.example.com' }));
```

The HTML template renders `DocsHtml` and loads the kit's two browser scripts:

```tsx
// src/includes/html.tsx
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DocsHtml, docsColorSchemeBootScript } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';

export default eco.html<JsxRenderable>({
	dependencies: {
		stylesheets: ['../styles/site.css'],
		scripts: [
			{ content: docsColorSchemeBootScript(docs) },
			{ src: '@ecopages/docs-kit/elements', ssr: true },
			'@ecopages/docs-kit/client',
		],
	},
	render: (props) => <DocsHtml docs={docs} {...props} />,
});
```

The stylesheet imports a Radiant UI theme, then the styles of Radiant UI and of the kit:

```css
/* src/styles/site.css */
@import '@ecopages/radiant-ui/themes/default';
@import '@ecopages/radiant-ui/styles.css';
@import '@ecopages/docs-kit/css/index.css';
```

One route renders every docs page:

```tsx
// src/pages/docs/[...slug]/index.tsx
import { eco } from '@ecopages/core';
import { docsPage } from '@ecopages/docs-kit/page';
import * as content from 'ecopages:content/docs';
import * as server from 'ecopages:content/docs/server';
import { docs } from '@/docs.config';

export default eco.page(docsPage(docs, content, server));
```

Four features are on by default and write a file each. Add their route files, which all look like this one:

```ts
// src/pages/llms.txt.file.ts
import { llmsTxtFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default llmsTxtFile(docs, entries);
```

| Route file                              | Factory              | Feature        |
| :-------------------------------------- | :------------------- | :------------- |
| `src/pages/llms.txt.file.ts`            | `llmsTxtFile()`      | `llmsTxt`      |
| `src/pages/docs/[...slug].md.file.ts`   | `markdownTwinFile()` | `markdownTwin` |
| `src/pages/search-index.json.file.ts`   | `searchIndexFile()`  | `search`       |
| `src/pages/404.md.file.ts`              | `notFoundTwinFile()` | `notFoundTwin` |

The build fails, naming the file, when one is missing. To do without a feature, set it to `false` in `features`.

## Documentation

- [Docs kit](https://ecopages.app/docs/ecosystem/docs-kit): every option, error pages, layouts and slots, badges, search, versions, URLs and the package exports.
- [Agent readiness](https://ecopages.app/docs/ecosystem/agent-readiness): what agents get, and how they find Markdown on a static host.

## License

MIT

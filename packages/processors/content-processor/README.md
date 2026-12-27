# @ecopages/content-processor

Build-time content collections for Ecopages. It scans MDX files, validates their front matter, and exposes each collection as a typed virtual module, `ecopages:content/<collection>`.

## Installation

```bash
bun add @ecopages/content-processor zod
```

Peer dependency: `@ecopages/core`. The examples use Zod for the schema; any [Standard Schema](https://standardschema.dev) library works, such as Valibot or ArkType.

## Usage

Register the processor in `eco.config.ts`, and give the integration that compiles the MDX the front matter plugin:

```typescript
import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { compareEntriesByField } from '@ecopages/content-processor';
import { contentProcessorPlugin } from '@ecopages/content-processor/plugin';
import { withContentMdxPlugins } from '@ecopages/content-processor/mdx';
import { docsFrontmatterSchema } from './src/content/docs-schema';

export default defineConfig({
	integrations: [ecopagesJsxPlugin({ mdx: { ...withContentMdxPlugins() } })],
	processors: [
		contentProcessorPlugin({
			options: {
				collections: {
					docs: {
						contentDir: 'content/docs',
						schema: docsFrontmatterSchema,
						orderBy: compareEntriesByField('order'),
						entryType: './src/content/docs-schema#DocsFrontmatter',
					},
				},
			},
		}),
	],
});
```

```typescript
// src/content/docs-schema.ts
import { z } from 'zod';

export const docsFrontmatterSchema = z.object({
	title: z.string(),
	description: z.string(),
	order: z.coerce.number().optional(),
});

export type DocsFrontmatter = z.infer<typeof docsFrontmatterSchema>;
```

Do not put `slug` or `segments` in the schema: the processor adds them from the file path.

A catch-all page renders the entries, here `src/pages/docs/[...slug].tsx` with Ecopages JSX:

```tsx
import { eco } from '@ecopages/core';
import { entries, getEntryBySegments } from 'ecopages:content/docs';
import { getComponent, getEntryDependencies } from 'ecopages:content/docs/server';

export default eco.page({
	paths: async () => entries.map((entry) => ({ params: { slug: entry.segments } })),
	props: async ({ params }) => ({ entry: getEntryBySegments([params.slug].flat() as string[]) }),
	metadata: ({ props }) => ({ title: props.entry.title, description: props.entry.description }),
	dependencies: async ({ props }) => getEntryDependencies(props.entry.slug),
	render: async ({ entry }) => {
		const Content = await getComponent(entry.slug);
		return <Content />;
	},
});
```

Each collection has three modules:

```typescript
import { entries, getEntry, getEntryBySegments } from 'ecopages:content/docs';
import { getComponent, getEntryDependencies } from 'ecopages:content/docs/server';
import { loadComponent } from 'ecopages:content/docs/component';
import type { Entry } from 'ecopages:content/docs';
```

- `entries` holds the validated front matter of every entry, with `slug` and `segments`, in the order of `orderBy`.
- `getComponent(slug)` loads the MDX component of one entry, and `getEntryDependencies(slug)` its scripts and stylesheets.
- `loadComponent(slug)` also works in the browser, for React pages that hydrate.

For the types, include `.eco/types.d.ts` in `tsconfig.json`; `ecopages types` writes it.

Routes, layouts and navigation stay in your app. [`@ecopages/docs-kit`](../../docs-kit/README.md) brings them for a documentation site.

The [Content Processor docs](https://ecopages.app/docs/ecosystem/content-processor) cover every option, a full page example, dev prewarm, types and reading entry sources.

## Package exports

| Import                               | Purpose                                                                   |
| :----------------------------------- | :------------------------------------------------------------------------ |
| `@ecopages/content-processor`        | `ContentScanner`, `readContentEntrySource()`, sort helpers, shared types. |
| `@ecopages/content-processor/plugin` | `contentProcessorPlugin()` for `eco.config.ts`.                           |
| `@ecopages/content-processor/types`  | `ContentEntry`, `ContentCollectionLoader`, `EntryComparator`.             |
| `@ecopages/content-processor/mdx`    | `remarkFrontmatter`, `withContentMdxPlugins()`.                           |

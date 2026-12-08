import { codeTabsToMarkdown } from '@ecopages/docs-kit/extract';
import { defineDocs } from '@ecopages/docs-kit/config';
import { compareDocsEntries, docsFrontmatterSchema } from './content/docs';
import { docsSite } from './docs.site';

/**
 * The docs site from `@ecopages/docs-kit`: its collection, plugins and Generated Files.
 *
 * @remarks
 * `eco.config.ts` spreads its MDX options, collection and sitemap URLs, and the Generated Files under `src/pages`
 * call `docs.files`, so a feature turned off in `src/docs.site.ts` removes its plugin and its file together. Pages
 * never import this module: it loads MDX tooling a start must not load.
 */
export const docs = defineDocs({
	...docsSite,
	collection: {
		name: 'docs',
		contentDir: 'content/docs',
		schema: docsFrontmatterSchema,
		orderBy: compareDocsEntries,
		entryType: './src/content/docs#DocsFrontmatter',
	},
	extract: {
		components: { '@/components/code-tabs': { CodeTabs: codeTabsToMarkdown } },
	},
});

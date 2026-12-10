import { defineDocs } from '@ecopages/docs-kit/config';
import { compareDocsEntries, DOCS_SECTION_CONFIG, docsFrontmatterSchema } from './content/docs';
import { SITE_DESCRIPTION, SITE_NAME } from './site';

/**
 * The docs site: its identity, collection, sections and features.
 *
 * @remarks
 * It loads no build tooling, so Pages import it for `docs.urls` and the layouts for `docs.site`. `eco.config.ts`
 * passes it to `docsMdx()` and the route files under `src/pages` to `llmsTxtFile()` and `markdownTwinFile()`, so a
 * feature turned off here removes its plugin and its links, and its route file then fails or lists nothing.
 */
export const docs = defineDocs({
	site: {
		title: SITE_NAME,
		logo: { light: '/favicon/favicon-light.svg', dark: '/favicon/favicon-dark.svg', alt: '' },
		nav: [{ label: 'Docs', href: '/docs/getting-started/introduction' }],
		social: [{ label: 'GitHub repository', href: 'https://github.com/ecopages/ecopages', icon: 'github' }],
	},
	collection: {
		name: 'docs',
		contentDir: 'content/docs',
		schema: docsFrontmatterSchema,
		orderBy: compareDocsEntries,
		entryType: './src/content/docs#DocsFrontmatter',
	},
	sections: DOCS_SECTION_CONFIG,
	features: {
		markdownTwin: true,
		llmsTxt: {
			title: SITE_NAME,
			summary: SITE_DESCRIPTION,
			preambleFile: 'content/llms-preamble.md',
		},
	},
});

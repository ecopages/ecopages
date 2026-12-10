import type { RadiantCodeTabItem } from '@ecopages/docs-kit/code-tabs';

/** A homepage code tab, with the file it is cut from. */
type HomeCodeTab = Extract<RadiantCodeTabItem, { code: string }> & { file: string };

/**
 * The code the homepage shows: how the site is wired, cut from the real files.
 *
 * @remarks
 * A `// ...` line marks an omission. `home-code.test.ts` checks that every other line is in its file, in order, so an
 * edit to one of these files that the snippet no longer matches fails the test.
 */
export const HOME_CODE_TABS: HomeCodeTab[] = [
	{
		id: 'docs-config',
		label: 'docs.config.ts',
		file: 'src/docs.config.ts',
		code: `import { defineDocs } from '@ecopages/docs-kit/config';
// ...
export const docs = defineDocs({
	site: {
		title: SITE_NAME,
		// ...
	},
	collection: {
		name: 'docs',
		contentDir: 'content/docs',
		schema: docsFrontmatterSchema,
		// ...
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
});`,
	},
	{
		id: 'eco-config',
		label: 'eco.config.ts',
		file: 'eco.config.ts',
		code: `import { docsMdx } from '@ecopages/docs-kit/mdx';
// ...
import { docs } from './src/docs.config';
// ...
export default defineConfig({
	sitemap: {
		enabled: true,
		extraUrls: docs.sitemap.extraUrls,
		// ...
	},
	// ...
		ecopagesJsxPlugin({
			extensions: ['.tsx'],
			mdx: docsMdx(docs),
		}),
	// ...
		contentProcessorPlugin({
			options: { collections: docs.collections },
		}),
	// ...
});`,
	},
	{
		id: 'llms-txt',
		label: 'llms.txt.file.ts',
		file: 'src/pages/llms.txt.file.ts',
		code: `import { llmsTxtFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default llmsTxtFile(docs, entries);`,
	},
];

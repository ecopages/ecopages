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
		title: 'Docs starter',
		// ...
	},
	sections: {
		'getting-started': { title: 'Getting Started', icon: gettingStartedIcon },
		guides: { title: 'Guides', icon: guidesIcon },
	},
	features: {
		llmsTxt: { preambleFile: 'content/llms-preamble.md' },
		// ...
	},
});`,
	},
	{
		id: 'eco-config',
		label: 'eco.config.ts',
		file: 'eco.config.ts',
		code: `import { withDocs } from '@ecopages/docs-kit/app';
// ...
import { docs } from './src/docs.config';
// ...
export default defineConfig(
	withDocs(docs, {
		processors: [
			// ...
		],
	}),
);`,
	},
	{
		id: 'docs-page',
		label: '[...slug]/index.tsx',
		file: 'src/pages/docs/[...slug]/index.tsx',
		code: `import { eco } from '@ecopages/core';
import { docsPage } from '@ecopages/docs-kit/page';
import * as content from 'ecopages:content/docs';
import * as server from 'ecopages:content/docs/server';
import { docs } from '@/docs.config';

export default eco.page(docsPage(docs, content, server));`,
	},
];

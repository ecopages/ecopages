import { defineDocs } from '@ecopages/docs-kit/config';
import { compareDocsEntries, DOCS_SECTION_CONFIG, docsFrontmatterSchema } from './content/docs';
import { ECOPAGES_GITHUB, SITE_NAME, SITE_DESCRIPTION } from './site';
import { SKILL_REFERENCE_MODULES } from './lib/docs/skill-reference-modules';

/**
 * The docs site: its identity, the `docs` collection, its sections and features.
 *
 * @remarks
 * It loads no build tooling, so Pages and Layouts import it for `docs.urls` and `docs.site`. The developer area at
 * `/dev` is a second collection the kit does not own: `eco.config.ts` registers it beside `docs.collections`, its
 * Layout renders the kit's `DocsLayout` with its own nav, and the search index adds its pages.
 */
export const docs = defineDocs({
	site: {
		title: SITE_NAME,
		logo: { light: '/favicon/favicon-light.svg', dark: '/favicon/favicon-dark.svg', alt: '' },
		nav: [{ label: 'Docs', href: '/docs/getting-started/introduction' }],
		social: [{ label: 'GitHub repository', href: ECOPAGES_GITHUB, icon: 'github' }],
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
		mermaid: true,
		markdownTwin: true,
		llmsTxt: {
			title: 'Ecopages Documentation',
			summary: SITE_DESCRIPTION,
			preambleFile: 'content/llms-preamble.md',
			extraSections: [
				{
					title: 'Agent skill',
					links: [
						{ title: 'Skill index', path: '/skill.txt' },
						...SKILL_REFERENCE_MODULES.map(({ title, path }) => ({ title, path: `/skill/${path}` })),
					],
				},
			],
		},
	},
});

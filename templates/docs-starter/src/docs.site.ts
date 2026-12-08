import type { DefineDocsOptions } from '@ecopages/docs-kit/config';
import { createDocsUrls } from '@ecopages/docs-kit/urls';
import { DOCS_SECTION_CONFIG } from './content/docs';
import { configuredSiteOrigin } from './lib/docs/site-meta';
import { SKILL_REFERENCE_MODULES } from './lib/docs/skill-reference-modules';

/**
 * The docs options Pages read too: origin, sections and features.
 *
 * @remarks
 * `src/docs.config.ts` builds the site from them with `defineDocs()`, which loads MDX tooling, so a Page that needs a
 * docs URL imports {@link docsUrls} from here instead, and a start never loads that tooling.
 */
export const docsSite = {
	site: { origin: configuredSiteOrigin() },
	sections: DOCS_SECTION_CONFIG,
	features: {
		markdownTwin: true,
		llmsTxt: {
			title: 'Ecopages Documentation',
			summary: 'Ecopages is a static site generator written in TypeScript.',
			preamble: [
				'## When to use this',
				'',
				'- Scaffold an HTML-first multi-page app with `npx ecopages init`.',
				'- Pick an Integration for your Pages and Layouts.',
				'- Choose a static, dynamic, or revalidating Cache Strategy for each Page.',
				'',
				'## How to read the docs',
				'',
				'- Follow the Markdown links for full page exports. HTML pages advertise the same URLs as alternates.',
				'- For a task-oriented build guide, start with the skill index.',
				'',
				'## CLI',
				'',
				'- Package [ecopages](https://www.npmjs.com/package/ecopages).',
				'- Run with `npx ecopages`, `pnpm dlx ecopages`, or `bunx ecopages`.',
			].join('\n'),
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
} as const satisfies Pick<DefineDocsOptions, 'site' | 'sections' | 'features'>;

/** The URLs of docs pages and their Markdown twins, the ones `docs.urls` builds. */
export const docsUrls = createDocsUrls(docsSite);

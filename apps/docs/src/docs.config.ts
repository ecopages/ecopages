import { defineDocs } from '@ecopages/docs-kit/config';
import {
	coreIcon,
	ecosystemIcon,
	gettingStartedIcon,
	integrationsIcon,
	pluginsIcon,
	recipesIcon,
	referenceIcon,
	serverIcon,
} from './content/docs/section-icons';
import { ECOPAGES_SKILL_DIR, ECOPAGES_SKILL_ROOT, SKILL_REFERENCE_MODULES } from './lib/docs/skill-reference-modules';

/** The repository, linked from the header, the homepage JSON-LD and each developer page's sources. */
export const ECOPAGES_GITHUB = 'https://github.com/ecopages/ecopages';

/**
 * The docs site: its identity, sections and features.
 *
 * @remarks
 * It loads no build tooling, so the Html, the Pages and the route files import it. The developer area at `/dev` is a
 * second collection the kit does not own: `eco.config.ts` registers it through `withDocs()`, its Layout is the kit's
 * docs layout with its own nav, and the search index adds its pages.
 */
export const docs = defineDocs({
	site: {
		title: 'Ecopages',
		description: 'Ecopages is a static site generator written in TypeScript.',
		logo: { light: '/favicon/favicon-light.svg', dark: '/favicon/favicon-dark.svg', alt: '' },
		nav: [{ label: 'Docs', href: '/docs/getting-started/introduction' }],
		social: [{ label: 'GitHub repository', href: ECOPAGES_GITHUB, icon: 'github' }],
		favicon: { light: '/favicon/favicon-dark.svg', dark: '/favicon/favicon-light.svg' },
		appleTouchIcon: '/favicon/apple-touch-icon.png',
		manifest: '/favicon/site.webmanifest',
		image: '/assets/images/default-og.png',
		organization: {
			name: 'Ecopages',
			url: '/',
			logo: '/favicon/apple-touch-icon.png',
			email: 'andrea.zanenghi@gmail.com',
			sameAs: [ECOPAGES_GITHUB],
		},
		trust: { about: '/about', contact: '/contact', privacy: '/privacy' },
	},
	sections: {
		'getting-started': { title: 'Getting Started', icon: gettingStartedIcon },
		core: { title: 'Core Concepts', icon: coreIcon },
		server: { title: 'Server', icon: serverIcon },
		integrations: { title: 'Integrations', icon: integrationsIcon },
		ecosystem: { title: 'Ecosystem', icon: ecosystemIcon },
		plugins: { title: 'Extending', icon: pluginsIcon },
		recipes: { title: 'Recipes', icon: recipesIcon },
		reference: { title: 'Reference', icon: referenceIcon },
	},
	features: {
		mermaid: true,
		llmsTxt: {
			title: 'Ecopages Documentation',
			preambleFile: 'content/llms-preamble.md',
			extraSections: [
				{
					title: 'Agent skill',
					links: [
						{ title: 'Agent Skills Discovery index', path: '/.well-known/agent-skills/index.json' },
						...SKILL_REFERENCE_MODULES.map(({ title, path }) => ({
							title,
							path: `${ECOPAGES_SKILL_ROOT}/${path}`,
						})),
					],
				},
			],
		},
		search: { groupBy: 'section', recentStorageKey: 'ecopages-docs:search' },
		agentSkills: { skills: [ECOPAGES_SKILL_DIR] },
	},
});

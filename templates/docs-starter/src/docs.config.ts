import { defineDocs } from '@ecopages/docs-kit/config';
import { gettingStartedIcon, guidesIcon } from './content/section-icons';

/**
 * The docs site: its identity, sections and features.
 *
 * @remarks
 * It loads no build tooling, so the Html, the Pages and the route files import it. `eco.config.ts` passes it to
 * `withDocs()`, which adds the MDX preset, the content collection, the sitemap URLs and the default metadata.
 * The commented options are opt-in agent readiness; see https://ecopages.app/docs/ecosystem/agent-readiness.
 */
export const docs = defineDocs({
	site: {
		title: 'Docs starter',
		description: 'An Ecopages docs template with MDX pages, sidebar navigation, and a theme toggle.',
		logo: { light: '/favicon/favicon-light.svg', dark: '/favicon/favicon-dark.svg', alt: '' },
		nav: [{ label: 'Docs', href: '/docs/getting-started/introduction' }],
		social: [{ label: 'GitHub repository', href: 'https://github.com/ecopages/ecopages', icon: 'github' }],
		favicon: { light: '/favicon/favicon-dark.svg', dark: '/favicon/favicon-light.svg' },
		appleTouchIcon: '/favicon/apple-touch-icon.png',
		manifest: '/favicon/site.webmanifest',
		image: '/assets/images/default-og.png',
		// Agent readiness, since the content is yours: edit the three pages under src/pages and the organization.
		// Add `telephone`, `address` (a PostalAddress) or `contactPoint` when you have them.
		organization: {
			name: 'Docs starter',
			url: '/',
			email: 'hello@example.com',
			sameAs: ['https://github.com/ecopages/ecopages'],
		},
		trust: { about: '/about', contact: '/contact', privacy: '/privacy' },
	},
	sections: {
		'getting-started': { title: 'Getting Started', icon: gettingStartedIcon },
		guides: { title: 'Guides', icon: guidesIcon },
	},
	features: {
		homeTwin: true,
		llmsTxt: { preambleFile: 'content/llms-preamble.md' },
		search: { recentStorageKey: 'docs-starter:search' },
		// Publish skill folders at /.well-known/agent-skills/ with the two route files under src/pages/.well-known/:
		// agentSkills: { skills: ['skills/my-skill'] },
		// Keep a snapshot of each minor beside the current docs, built with ECOPAGES_DOCS_VERSION set;
		// see https://ecopages.app/docs/ecosystem/docs-kit#versions:
		// versions: true,
	},
});

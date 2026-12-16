import { defineDocs } from '@ecopages/docs-kit/config';
import {
	compareWikiEntries,
	formatCategoryTitle,
	getCategoryOrder,
	WIKI_ROOT,
	wikiFrontmatterSchema,
} from './content/wiki';

/**
 * The wiki site: its identity, sidebar sections and features, on `@ecopages/docs-kit`.
 *
 * @remarks
 * It loads no build tooling, so the Html, the Pages and the route files import it, and `eco.config.ts` passes it to
 * `withDocs()`. The kit's collection is the wiki collection, `ecopages:content/wiki`, ordered by the vault's
 * `sortspec.md` files. Sections are the categories in the order ingest wrote to `wiki-sort-order.json`, which lists
 * every category the vault has.
 *
 * Wiki pages live under `root`, `/wiki/<category>/<page>`, with their Markdown twins beside them, and `labels` gives
 * the kit's wording the wiki's name. A page's `summary` is its kit `description`, so the sidebar, the head, the
 * catalog and `llms.txt` all show it.
 */
export const docs = defineDocs({
	root: WIKI_ROOT,
	labels: {
		docs: 'Wiki',
		docsIndex: 'Wiki index',
		llmsTxtNote: 'every page of the wiki, listed for agents',
		searchLabel: 'Search the wiki',
		searchPlaceholder: 'Search the wiki',
		navigation: 'Wiki navigation',
		openNavigation: 'Open wiki navigation',
		closeNavigation: 'Close wiki navigation',
	},
	site: {
		title: 'LLM Wiki',
		description: 'A persistent, LLM-maintained knowledge base',
		logo: { light: '/favicon/favicon-light.svg', dark: '/favicon/favicon-dark.svg', alt: '' },
		favicon: { light: '/favicon/favicon-dark.svg', dark: '/favicon/favicon-light.svg' },
		appleTouchIcon: '/favicon/apple-touch-icon.png',
		manifest: '/favicon/site.webmanifest',
		image: '/favicon/favicon.svg',
	},
	collection: {
		name: 'wiki',
		contentDir: 'content/wiki',
		schema: wikiFrontmatterSchema.transform((frontmatter) => ({
			...frontmatter,
			description: frontmatter.summary,
		})),
		orderBy: compareWikiEntries,
		entryType: './src/content/wiki#WikiFrontmatter',
	},
	sections: Object.fromEntries(
		getCategoryOrder().map((category) => [category, { title: formatCategoryTitle(category) }]),
	),
	features: {
		mermaid: true,
		homeTwin: true,
		search: { groupBy: 'section', recentStorageKey: 'llm-wiki:search' },
	},
});

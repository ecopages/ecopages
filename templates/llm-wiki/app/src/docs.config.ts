import { defineDocs } from '@ecopages/docs-kit/config';
import { compareWikiEntries, formatCategoryTitle, getCategoryOrder, wikiFrontmatterSchema } from './content/wiki';

/**
 * The wiki site: its identity, sidebar sections and features, on `@ecopages/docs-kit`.
 *
 * @remarks
 * It loads no build tooling, so the Html, the Pages and the route files import it, and `eco.config.ts` passes it to
 * `withDocs()`. The kit's collection is the wiki collection, `ecopages:content/wiki`, ordered by the vault's
 * `sortspec.md` files. Sections are the categories in the order ingest wrote to `wiki-sort-order.json`, which lists
 * every category the vault has.
 *
 * Wiki pages live at `/wiki/<category>/<page>`, not under the kit's `/docs`, so the route files build their own URLs:
 * the catch-all page, its Markdown twin and the search index. `markdownTwin` is off for the same reason (the kit's
 * twin route serves `/docs`), and `llmsTxt` is off because the kit's index links `/docs` pages; `index.md` at the
 * vault root is the catalog agents read.
 */
export const docs = defineDocs({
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
		schema: wikiFrontmatterSchema,
		orderBy: compareWikiEntries,
		entryType: './src/content/wiki#WikiFrontmatter',
	},
	sections: Object.fromEntries(
		getCategoryOrder().map((category) => [category, { title: formatCategoryTitle(category) }]),
	),
	features: {
		mermaid: true,
		markdownTwin: false,
		llmsTxt: false,
		search: { groupBy: 'section', recentStorageKey: 'llm-wiki:search' },
	},
});

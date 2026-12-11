import { eco } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { wikiEntries } from '@/content-nav';
import { getWikiMarkdown } from '@/lib/wiki/markdown';

/**
 * The Markdown twin of every wiki page, `/wiki/<category>/<page>.md`.
 *
 * @remarks
 * `ecopages dev` and `ecopages start` also answer the page's own URL with it when the request prefers
 * `text/markdown`, with `Vary: Accept`; a static host serves the `.md` file only.
 */
export default eco.file({
	paths: async () => wikiEntries.map((entry) => ({ params: { slug: [...entry.segments] } })),
	content: async ({ params }) => {
		const slug = [params.slug].flat().join('/');
		const markdown = await getWikiMarkdown(slug);
		if (markdown === null) throw HttpError.NotFound(`No wiki page has the Markdown twin "${slug}".`);
		return markdown;
	},
});

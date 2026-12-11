import { eco } from '@ecopages/core';
import type { GetMetadata, GetProps, PageParams } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { DocsPageMetadata } from '@ecopages/docs-kit/layouts';
import type { JsxRenderable } from '@ecopages/jsx';
import { getComponent, getEntryDependencies } from 'ecopages:content/wiki/server';
import { WikiSources } from '@/components/wiki-sources';
import type { WikiContentEntry } from '@/content/wiki';
import { wikiCrumbs, wikiEntries, wikiPagePath } from '@/content-nav';
import { docs } from '@/docs.config';
import { WikiLayout } from '@/layouts/wiki-layout';
import { parseWikiCatchAllSegments } from '@/lib/wiki/catch-all';
import { wikiMarkdownAlternatePath } from '@/lib/wiki/markdown';

type WikiPageProps = {
	slug: string;
	title: string;
	summary: string;
	sources: string[];
};

function findWikiEntry(slugParam: PageParams[string] | undefined): WikiContentEntry {
	const slug = parseWikiCatchAllSegments(slugParam).join('/');
	const entry = wikiEntries.find((candidate) => candidate.slug === slug);
	if (!entry) {
		throw HttpError.NotFound(`Unknown wiki entry: ${slug}`);
	}
	return entry;
}

const getProps: GetProps<WikiPageProps> = async ({ params }) => {
	const entry = findWikiEntry(params.slug);
	return { slug: entry.slug, title: entry.title, summary: entry.summary, sources: entry.sources ?? [] };
};

const getMetadata: GetMetadata<WikiPageProps> = ({ props }): DocsPageMetadata => {
	const url = wikiPagePath(props.slug);
	return {
		title: `${props.title} | ${docs.site.title}`,
		description: props.summary,
		url,
		markdownTwin: wikiMarkdownAlternatePath(props.slug),
		breadcrumbs: wikiCrumbs(url),
		ogType: 'article',
	};
};

/**
 * Every wiki page, at `/wiki/<category>/<page>`, in the kit's docs layout.
 *
 * @remarks
 * The kit's `docsPage()` serves its collection under `/docs`, so the wiki keeps this route and gives the layout and
 * the head the page's Site Path and Markdown twin itself.
 */
export default eco.page<WikiPageProps, JsxRenderable>({
	layout: {
		component: WikiLayout,
		props: ({ params }) => {
			const { slug } = findWikiEntry(params?.slug);
			return { currentPath: wikiPagePath(slug), markdownTwin: wikiMarkdownAlternatePath(slug) };
		},
	},
	paths: async () => wikiEntries.map((entry) => ({ params: { slug: entry.segments } })),
	props: getProps,
	metadata: getMetadata,
	dependencies: async ({ props }) => getEntryDependencies(props.slug),
	render: async ({ slug, sources }) => {
		const Content = await getComponent(slug);
		return (
			<>
				{await Content({})}
				<WikiSources sources={sources} />
			</>
		);
	},
});

import { eco } from '@ecopages/core';
import type { GetMetadata, GetProps } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { JsxRenderable } from '@ecopages/jsx';
import { entries } from 'ecopages:content/docs';
import { getComponent, getEntryDependencies } from 'ecopages:content/docs/server';
import type { DocsContentEntry } from '@/content/docs';
import { parseDocsCatchAllSegments, resolveFromCatchAll } from '@/lib/docs/resolve-from-catch-all';
import { DocsLayout } from '@/layouts/docs-layout';

type DocsCatchAllProps = {
	entry: DocsContentEntry;
};

/**
 * @remarks Fallback `ecopages:content/*` types use untyped frontmatter until collection generate runs.
 */
function asDocsContentEntry(entry: (typeof entries)[number]): DocsContentEntry {
	return entry as DocsContentEntry;
}

const getMetadata: GetMetadata<DocsCatchAllProps> = ({ props: { entry } }) => ({
	title: `Docs | ${entry.title}`,
	description: entry.description ?? '',
	url: `/docs/${entry.slug}`,
	markdownTwin: entry.llms !== false,
});

const getProps: GetProps<DocsCatchAllProps> = async ({ params }) => {
	const segments = parseDocsCatchAllSegments(params.slug);
	const slug = segments.join('/');
	const found = entries.find((candidate) => candidate.slug === slug);

	if (!found) {
		throw HttpError.NotFound(`Unknown docs entry: ${slug}`);
	}

	return {
		entry: asDocsContentEntry(found),
	};
};

export default eco.page<DocsCatchAllProps, JsxRenderable>({
	layout: {
		component: DocsLayout,
		props: ({ params }) => {
			const slug = parseDocsCatchAllSegments(params?.slug).join('/');
			const entry = entries.find((candidate) => candidate.slug === slug);
			return {
				...resolveFromCatchAll(params?.slug),
				markdownPath: entry && entry.llms !== false ? `/docs/${slug}.md` : undefined,
			};
		},
	},
	paths: async () =>
		entries.map((entry) => ({
			params: {
				slug: entry.segments,
			},
		})),
	props: getProps,
	metadata: getMetadata,
	dependencies: ({ props }) => getEntryDependencies(props.entry.slug),
	render: async ({ entry }) => {
		const Content = await getComponent(entry.slug);

		return <section class="docs-page">{await Content({})}</section>;
	},
});

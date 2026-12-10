import { eco } from '@ecopages/core';
import type { GetMetadata, GetProps } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { JsxRenderable } from '@ecopages/jsx';
import { entries } from 'ecopages:content/docs';
import { getComponent, getEntryDependencies } from 'ecopages:content/docs/server';
import { docs } from '@/docs.config';
import { DocsLayout } from '@/layouts/docs-layout';
import { docsCrumbs } from '@/lib/content-nav';
import { parseDocsCatchAllSegments } from '@/lib/docs/resolve-from-catch-all';

type DocsCatchAllProps = {
	slug: string;
	title: string;
	description?: string;
	markdownTwin: string | null;
};

const getMetadata: GetMetadata<DocsCatchAllProps> = ({
	props: { slug, title, description, markdownTwin },
	appConfig,
}) => {
	const url = docs.urls.page({ slug });
	return {
		title: `Docs | ${title}`,
		description: description ?? '',
		url,
		markdownTwin,
		breadcrumbs: docsCrumbs(url),
		origin: appConfig.baseUrl,
	};
};

const getProps: GetProps<DocsCatchAllProps> = async ({ params }) => {
	const slug = parseDocsCatchAllSegments(params.slug).join('/');
	const entry = entries.find((candidate) => candidate.slug === slug);

	if (!entry) {
		throw HttpError.NotFound(`Unknown docs entry: ${slug}`);
	}

	return {
		slug: entry.slug,
		title: entry.title,
		description: entry.description,
		markdownTwin: docs.urls.markdownTwin(entry),
	};
};

export default eco.page<DocsCatchAllProps, JsxRenderable>({
	layout: {
		component: DocsLayout,
		props: ({ params }) => {
			const slug = parseDocsCatchAllSegments(params?.slug).join('/');
			const entry = entries.find((candidate) => candidate.slug === slug);
			return {
				currentPath: entry && docs.urls.page(entry),
				markdownTwin: (entry && docs.urls.markdownTwin(entry)) ?? undefined,
			};
		},
	},
	paths: async () => entries.map((entry) => ({ params: { slug: entry.segments } })),
	props: getProps,
	metadata: getMetadata,
	dependencies: ({ props }) => getEntryDependencies(props.slug),
	render: async ({ slug }) => {
		const Content = await getComponent(slug);

		return await Content({});
	},
});

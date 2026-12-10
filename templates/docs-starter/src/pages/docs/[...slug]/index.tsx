import { eco } from '@ecopages/core';
import type { GetMetadata, GetProps } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { JsxRenderable } from '@ecopages/jsx';
import { entries } from 'ecopages:content/docs';
import { getComponent, getEntryDependencies } from 'ecopages:content/docs/server';
import { parseDocsCatchAllSegments } from '@/lib/docs/resolve-from-catch-all';
import { buildDocsCrumbs } from '@ecopages/docs-kit/components';
import { docsNav } from '@/content-nav';
import { DocsLayout } from '@/layouts/docs-layout';
import { docs } from '@/docs.config';

type DocsCatchAllProps = {
	section: string;
	slug: string;
	title: string;
	description?: string;
	path: string;
	markdownTwin: string | null;
};

const getMetadata: GetMetadata<DocsCatchAllProps> = ({
	props: { path, title, description, markdownTwin },
	appConfig,
}) => ({
	title: `Docs | ${title}`,
	description: description ?? '',
	url: docs.urls.page({ slug: path }),
	markdownTwin,
	breadcrumbs: buildDocsCrumbs(docsNav, docs.urls.page({ slug: path })),
	origin: appConfig.baseUrl,
});

const getProps: GetProps<DocsCatchAllProps> = async ({ params }) => {
	const segments = parseDocsCatchAllSegments(params.slug);
	const slug = segments.join('/');
	const entry = entries.find((candidate) => candidate.slug === slug);

	if (!entry) {
		throw HttpError.NotFound(`Unknown docs entry: ${slug}`);
	}

	return {
		section: entry.segments[0]!,
		slug: entry.segments[entry.segments.length - 1]!,
		title: entry.title,
		path: entry.slug,
		markdownTwin: docs.urls.markdownTwin(entry),
		description: entry.description,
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
	paths: async () =>
		entries.map((entry) => ({
			params: {
				slug: entry.segments,
			},
		})),
	props: getProps,
	metadata: getMetadata,
	dependencies: async ({ props }) => getEntryDependencies(props.path),
	render: async ({ path }) => {
		const Content = await getComponent(path);

		return await Content({});
	},
});

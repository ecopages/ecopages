import type {
	EcoComponent,
	ErrorPageTemplateProps,
	PageDependenciesResult,
	PageParams,
	StaticPageOptions,
} from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { JsxRenderable } from '@ecopages/jsx';
import type { Docs, DocsEntry } from '@ecopages/docs-kit/config';
import {
	docsBaseLayout,
	docsLayout,
	docsLayoutCrumbs,
	DocsErrorView,
	type DocsLayoutOptions,
	type DocsPageMetadata,
} from '@ecopages/docs-kit/layouts';

/** The metadata module of the docs collection, `import * as content from 'ecopages:content/docs'`. */
export type DocsContentModule = { readonly entries: readonly DocsEntry[] };

/** The server module of the docs collection, `import * as server from 'ecopages:content/docs/server'`. */
export type DocsServerModule = {
	getComponent(slug: string): Promise<EcoComponent<Record<string, unknown>>>;
	getEntryDependencies(slug: string): Promise<PageDependenciesResult>;
};

/** The docs layout's options without the nav, which the page builds from the collection. */
export type DocsPageLayoutOptions = Omit<DocsLayoutOptions, 'nav'>;

export type DocsPageOptions = {
	layout?: DocsPageLayoutOptions;
	/** The page title, `<entry title> | <site title>` by default. */
	title?: (entry: DocsEntry) => string;
};

/** The props of a docs page, plain data from the collection entry. */
export type DocsPageProps = {
	slug: string;
	title: string;
	description?: string;
	markdownTwin: string | null;
};

function findEntry(entries: readonly DocsEntry[], slugParam: PageParams[string] | undefined): DocsEntry | undefined {
	const slug = Array.isArray(slugParam) ? slugParam.join('/') : slugParam;
	return entries.find((entry) => entry.slug === slug);
}

/**
 * The Page of every docs page, for the catch-all route `src/pages/docs/[...slug]/index.tsx`:
 *
 * ```tsx
 * import * as content from 'ecopages:content/docs';
 * import * as server from 'ecopages:content/docs/server';
 *
 * export default eco.page(docsPage(docs, content, server));
 * ```
 *
 * @remarks
 * It lists a path per entry, renders the entry's MDX in `docsLayout()` with the collection's nav, and gives the page
 * its title, description, URL, Markdown twin and breadcrumb trail as {@link DocsPageMetadata}. The route file keeps
 * the literal `eco.page()` call core reads a Page from. A URL with no entry answers 404.
 *
 * @throws When an entry's slug has fewer than two segments: a docs page lives at `/docs/<section>/<page>`.
 */
export function docsPage(
	docs: Docs,
	content: DocsContentModule,
	server: DocsServerModule,
	options: DocsPageOptions = {},
): StaticPageOptions<DocsPageProps, JsxRenderable> {
	const { entries } = content;
	const { contentDir } = docs.collections[docs.collectionName]!;
	const layoutOptions: DocsLayoutOptions = { ...options.layout, nav: docs.nav(entries) };
	const title = options.title ?? ((entry: DocsEntry) => `${entry.title} | ${docs.site.title}`);

	return {
		layout: {
			component: docsLayout(docs, layoutOptions),
			props: ({ params }) => {
				const entry = findEntry(entries, params?.slug);
				return entry ? { currentPath: docs.urls.page(entry), markdownTwin: docs.urls.markdownTwin(entry) } : {};
			},
		},
		paths: async () =>
			entries.map((entry) => {
				if (entry.segments.length < 2) {
					throw new Error(
						`[@ecopages/docs-kit] The docs entry "${entry.slug}" is not in a section: move it to ${contentDir}/<section>/${entry.slug}.mdx.`,
					);
				}
				return { params: { slug: [...entry.segments] } };
			}),
		props: async ({ params }) => {
			const entry = findEntry(entries, params.slug);
			if (!entry) throw HttpError.NotFound(`Unknown docs entry: ${[params.slug].flat().join('/')}`);
			return {
				slug: entry.slug,
				title: title(entry),
				description: entry.description,
				markdownTwin: docs.urls.markdownTwin(entry),
			};
		},
		metadata: ({ props }): DocsPageMetadata => {
			const url = docs.urls.page(props);
			return {
				title: props.title,
				description: props.description ?? docs.site.description,
				url,
				markdownTwin: props.markdownTwin,
				breadcrumbs: docsLayoutCrumbs(layoutOptions, url),
				ogType: 'article',
			};
		},
		dependencies: ({ props }) => server.getEntryDependencies(props.slug),
		render: async ({ slug }) => {
			const Content = await server.getComponent(slug);
			return (await Content({})) as JsxRenderable;
		},
	};
}

export type DocsErrorPageOptions = {
	/** The docs layout's options, for a site that passes `content`; only `slots` apply without it. */
	layout?: DocsPageLayoutOptions;
};

/**
 * The Page of a docs site's error pages, `src/pages/404.tsx` and `src/pages/500.tsx`:
 * `export default eco.page(docsErrorPage(docs, content))`.
 *
 * @remarks
 * With the collection's `content` it renders in `docsLayout()` with the sidebar, and links to the first docs page;
 * without it, in `docsBaseLayout()`. Its metadata is the app's `defaultMetadata`.
 */
export function docsErrorPage(
	docs: Docs,
	content?: DocsContentModule,
	options: DocsErrorPageOptions = {},
): StaticPageOptions<ErrorPageTemplateProps, JsxRenderable> {
	const nav = content ? docs.nav(content.entries) : undefined;
	const docsHref = nav?.sections[0]?.items[0]?.href;
	return {
		layout: nav
			? docsLayout(docs, { ...options.layout, nav })
			: docsBaseLayout(docs, { slots: options.layout?.slots }),
		metadata: ({ appConfig }) => appConfig.defaultMetadata,
		render: ({ status, message, stack }) => DocsErrorView({ docs, status, message, stack, docsHref }),
	};
}

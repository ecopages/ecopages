import {
	mergePageDependencies,
	type EcoComponent,
	type EcoComponentDependencies,
	type ErrorPageTemplateProps,
	type LayoutProps,
	type PageDependenciesResult,
	type PageParams,
	type StaticPageOptions,
} from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { JsxRenderable } from '@ecopages/jsx';
import { buildDocsCrumbs, flattenDocsNav, type DocsCrumb } from '@ecopages/docs-kit/components';
import { docsEntryPath, type Docs, type DocsEntry } from '@ecopages/docs-kit/config';
import {
	docsBaseLayout,
	docsLayout,
	docsLayoutCrumbs,
	DocsErrorView,
	type DocsLayoutOptions,
	type DocsPageLayoutProps,
	type DocsPageMetadata,
} from '@ecopages/docs-kit/layouts';
import { DocsSectionIndexView, sectionIndexesOf, type DocsPageSectionIndex } from './section-index.tsx';

/** The metadata module of the docs collection, `import * as content from 'ecopages:content/docs'`. */
export type DocsContentModule = { readonly entries: readonly DocsEntry[] };

/** The server module of the docs collection, `import * as server from 'ecopages:content/docs/server'`. */
export type DocsServerModule = {
	getComponent(slug: string): Promise<EcoComponent<Record<string, unknown>>>;
	getEntryDependencies(slug: string): Promise<PageDependenciesResult>;
};

/** A Layout of the site's own that renders a docs page, given the props the kit's docs layout takes. */
export type DocsPageLayout = (props: LayoutProps<JsxRenderable> & DocsPageLayoutProps) => JsxRenderable;

/** The docs layout's options without the nav, which the page builds from the collection. */
export type DocsPageLayoutOptions = Omit<DocsLayoutOptions, 'nav'> & {
	/**
	 * A Layout of the site's own, rendered instead of the kit's docs layout. The other options still give the page's
	 * breadcrumb trail in its metadata, so a Layout that renders a trail builds the same one.
	 */
	component?: DocsPageLayout;
};

/** What a page needs in the browser besides its entry's own module, such as the islands its MDX embeds. */
export type DocsPageDependencies =
	| EcoComponentDependencies
	| ((
			entry: DocsEntry,
	  ) =>
			| EcoComponentDependencies
			| PageDependenciesResult
			| undefined
			| Promise<EcoComponentDependencies | PageDependenciesResult | undefined>);

export type DocsPageOptions = {
	layout?: DocsPageLayoutOptions;
	/** The page title, `<entry title> | <site title>` by default. */
	title?: (entry: DocsEntry) => string;
	/**
	 * Dependencies merged after each entry's own: one set for every page, or a function of the entry.
	 *
	 * @remarks
	 * The entry's dependencies hold only its compiled module, so an island it embeds, a React component through
	 * `EcoEmbed` for example, or a Browser Script its demos need, goes here. Relative paths resolve against the route
	 * file.
	 */
	dependencies?: DocsPageDependencies;
};

/** The props of a docs page, plain data from the collection entry. */
export type DocsPageProps = {
	slug: string;
	title: string;
	description?: string;
	markdownTwin: string | null;
};

/** The entry a route's `slug` param names, matched against its path under the docs root. */
function findEntry(entries: readonly DocsEntry[], slugParam: PageParams[string] | undefined): DocsEntry | undefined {
	const path = Array.isArray(slugParam) ? slugParam.join('/') : slugParam;
	return entries.find((entry) => docsEntryPath(entry.slug) === path);
}

/**
 * The Page of every docs page, for the catch-all route under the docs root, `src/pages/docs/[...slug]/index.tsx` by
 * default or `src/pages/[...slug]/index.tsx` for the root `/`:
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
 * the literal `eco.page()` call core reads a Page from. A URL with no entry answers 404. A docs page lives at
 * `<root>/<section>/<page>`, `content/docs/<section>/index.mdx` is its section's landing page at `<root>/<section>`,
 * and one sub-level of nested pages (`content/docs/<section>/<group>/index.mdx` plus sibling `<page>.mdx` files)
 * serves at `<root>/<section>/<group>/` and `<root>/<section>/<group>/<page>/`. A section without a landing page gets
 * a generated one there instead, which lists the section's pages (and nested children) with their badges and
 * descriptions, so the section's URL never answers 404; the sidebar still links the section's first page, as before.
 * Under the root `/` the route matches every path no other route claims, but core ranks it last: an exact route such
 * as `/` or `/404`, a dynamic route and a more specific catch-all each win over it.
 *
 * @throws When an entry's slug has one segment (`content/docs/<page>.mdx`: a page belongs to a section), or when
 * `docs.nav(entries)` rejects nesting deeper than one sub-level, an orphan child without `<section>/<group>/index.mdx`,
 * or a flat page colliding with `<section>/<group>/index.mdx`.
 */
export function docsPage(
	docs: Docs,
	content: DocsContentModule,
	server: DocsServerModule,
	options: DocsPageOptions = {},
): StaticPageOptions<DocsPageProps, JsxRenderable> {
	const { entries } = content;
	const { contentDir } = docs.collections[docs.collectionName]!;
	const { component, ...layout } = options.layout ?? {};
	const nav = docs.nav(entries);
	const sectionIndexes = sectionIndexesOf(nav);
	const pageEntries = [...entries, ...sectionIndexes.map((index) => index.entry)];
	const findSectionIndex = (slug: string) => sectionIndexes.find((index) => index.entry.slug === slug);
	const navCrumbs = (path: string | undefined) =>
		buildDocsCrumbs(nav, path, { label: docs.labels.docs, ...(layout.home ? { home: layout.home } : {}) });
	const layoutOptions: DocsLayoutOptions = {
		...layout,
		nav,
		crumbs:
			layout.crumbs ?? ((path) => sectionIndexCrumbs(path, sectionIndexes, docs, navCrumbs) ?? navCrumbs(path)),
	};
	const title = options.title ?? ((entry: DocsEntry) => `${entry.title} | ${docs.site.title}`);
	const extraDependencies = options.dependencies;

	return {
		layout: {
			component: component ?? docsLayout(docs, layoutOptions),
			props: ({ params }) => {
				const entry = findEntry(pageEntries, params?.slug);
				return entry ? { currentPath: docs.urls.page(entry), markdownTwin: docs.urls.markdownTwin(entry) } : {};
			},
		},
		paths: async () =>
			pageEntries.map((entry) => {
				if (entry.segments.length < 2) {
					throw new Error(
						`[@ecopages/docs-kit] The docs entry "${entry.slug}" is not in a section: move it to ${contentDir}/<section>/${entry.slug}.mdx, or to ${contentDir}/${entry.slug}/index.mdx to make it the landing page of a section "${entry.slug}".`,
					);
				}
				return { params: { slug: docsEntryPath(entry.slug).split('/') } };
			}),
		props: async ({ params }) => {
			const entry = findEntry(pageEntries, params.slug);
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
				breadcrumbs: docsLayoutCrumbs(docs, layoutOptions, url),
				ogType: 'article',
			};
		},
		dependencies: async ({ props }) => {
			if (findSectionIndex(props.slug)) return {};
			const own = await server.getEntryDependencies(props.slug);
			if (!extraDependencies) return own;
			const entry = entries.find((candidate) => candidate.slug === props.slug);
			const extra =
				typeof extraDependencies === 'function' ? entry && (await extraDependencies(entry)) : extraDependencies;
			return mergePageDependencies(own, extra);
		},
		render: async ({ slug }) => {
			const sectionIndex = findSectionIndex(slug);
			if (sectionIndex) return DocsSectionIndexView({ docs, index: sectionIndex });
			const Content = await server.getComponent(slug);
			return (await Content({})) as JsxRenderable;
		},
	};
}

/**
 * The breadcrumb trail of the generated section index at `path`, or `undefined` when no index is there: the trail of
 * the section's pages without the page, ending at the section, whose crumb is the index itself.
 */
function sectionIndexCrumbs(
	path: string | undefined,
	sectionIndexes: readonly DocsPageSectionIndex[],
	docs: Docs,
	trailOf: (path: string) => DocsCrumb[],
): DocsCrumb[] | undefined {
	const index = sectionIndexes.find((candidate) => docs.urls.page(candidate.entry) === path);
	if (!index || path === undefined) return undefined;
	return [...trailOf(index.items[0]!.href).slice(0, -2), { label: index.entry.title, href: path }];
}

/**
 * The props of a docs error page: the Site Path of the app's sitemap, or `null` when it writes none, which its `props`
 * hook reads, and core's error props.
 *
 * @remarks
 * Core's `StaticPageOptions<T>` types the `props` hook's return and `render`'s props with the one `T`, but core
 * passes the error props with the render, over what the hook returns, so the hook cannot return them and they are
 * typed optional. `render` defaults `status` to 500 for that reason only: core always passes it to an error page.
 * Splitting the two types is a change to core, not to the kit.
 */
export type DocsErrorPageProps = Partial<ErrorPageTemplateProps> & { sitemapPath: string | null };

export type DocsErrorPageOptions = {
	/**
	 * The docs layout's options, for a site that passes `content`; only `slots` apply without it. `component` replaces
	 * the kit's layout with the site's, such as the Layout of its homepage.
	 */
	layout?: Omit<DocsPageLayoutOptions, 'component'> & {
		component?: (props: LayoutProps<JsxRenderable>) => JsxRenderable;
	};
};

/**
 * The Page of a docs site's error pages, `src/pages/404.tsx` and `src/pages/500.tsx`:
 * `export default eco.page(docsErrorPage(docs, content))`.
 *
 * @remarks
 * With the collection's `content` it renders in `docsLayout()` with the sidebar, and links to the first docs page;
 * without it, in `docsBaseLayout()`. `layout.component` replaces either. Its metadata is the app's `defaultMetadata`.
 * Its `props` hook reads core's `appConfig.sitemapPath`, so the not-found view links the sitemap only when the app
 * writes one, under its configured file name, at build and under `ecopages start` alike; core runs it for an error
 * page, which has no request.
 */
export function docsErrorPage(
	docs: Docs,
	content?: DocsContentModule,
	options: DocsErrorPageOptions = {},
): StaticPageOptions<DocsErrorPageProps, JsxRenderable> {
	const { component, ...layout } = options.layout ?? {};
	const nav = content ? docs.nav(content.entries) : undefined;
	const docsHref = nav ? flattenDocsNav(nav)[0]?.href : undefined;
	return {
		layout:
			component ?? (nav ? docsLayout(docs, { ...layout, nav }) : docsBaseLayout(docs, { slots: layout.slots })),
		props: async ({ appConfig }) => ({ sitemapPath: appConfig.sitemapPath }),
		metadata: ({ appConfig }) => appConfig.defaultMetadata,
		render: ({ status = 500, message, stack, sitemapPath }) =>
			DocsErrorView({ docs, status, message, stack, docsHref, sitemapPath }),
	};
}

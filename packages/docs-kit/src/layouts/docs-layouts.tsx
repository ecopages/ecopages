import type { LayoutProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { buildDocsCrumbs, type DocsCrumb, type DocsNav } from '@ecopages/docs-kit/components';
import type { Docs } from '@ecopages/docs-kit/config';
import { BaseLayout } from './base-layout.tsx';
import { CopyForLlm } from './copy-for-llm.tsx';
import { DocsLayout, type DocsTocOptions } from './docs-layout.tsx';
import { DocsSearchPalette } from './docs-search-palette.tsx';

/** A slot's content, rendered for each page. */
export type DocsSlot = () => JsxRenderable;

/** The slots both layouts share. Each is empty, or the kit's default, when left out. */
export type DocsShellSlotRenderers = {
	/** Replaces the whole header. Render `SiteHeader` inside it to keep the default one. */
	header?: DocsSlot;
	/** Replaces the brand inside the header's home link. */
	logo?: DocsSlot;
	/** In the header, after the home link, such as a version badge. */
	afterBrand?: DocsSlot;
	/** In the header, between the brand and the links: `DocsSearchPalette` while `features.search` is on. */
	search?: DocsSlot;
	/** A full-width strip above the header, such as an announcement. */
	banner?: DocsSlot;
};

/** The slots of the docs layout: the shared ones, and those around the sidebar and the article. */
export type DocsLayoutSlotRenderers = DocsShellSlotRenderers & {
	/** Below the sidebar's links. */
	sidebarFooter?: DocsSlot;
	/** Between the article and the previous and next links. */
	afterArticle?: DocsSlot;
};

export type DocsBaseLayoutOptions = {
	slots?: DocsShellSlotRenderers;
};

export type DocsLayoutOptions = {
	/** The sidebar, which also orders the crumbs and the previous and next links. */
	nav: DocsNav;
	/**
	 * The id the sidebar persists by across client navigation, `docs-sidebar` by default.
	 *
	 * @remarks
	 * A second collection with its own sidebar, such as a `/dev` area, gives its layout another id: a shared id would
	 * keep one area's sidebar on the other's pages.
	 */
	sidebarId?: string;
	/** The first crumb of every trail, such as a link home. */
	home?: DocsCrumb;
	/**
	 * The breadcrumb trail of the page at a Site Path, `buildDocsCrumbs(nav, path, { home, label })` by default, with
	 * `label` the site's `docs.labels.docs`. A second
	 * collection gives its own.
	 */
	crumbs?: (currentPath: string | undefined) => readonly DocsCrumb[];
	/**
	 * The Site Path of the search index the header's palette loads, `docs.urls.searchIndex()` when left out.
	 *
	 * @remarks
	 * A second collection with an index of its own, written by `collectionSearchIndexFile()` at that path, names it
	 * here, so a page of the collection searches its own pages. A `search` slot replaces the palette and ignores it.
	 */
	searchIndex?: string;
	/** Which headings the table of contents lists: `h2,h3`, less those inside `[data-toc-exclude]`, by default. */
	toc?: DocsTocOptions;
	slots?: DocsLayoutSlotRenderers;
};

/** The props a docs page's layout entry passes, as plain data. */
export type DocsPageLayoutProps = {
	/** The Site Path of the page; an error page has none. */
	currentPath?: string;
	/** The Site Path of the page's Markdown twin, which Copy for LLM fetches. */
	markdownTwin?: string | null;
};

/** The breadcrumb trail a docs layout built with `options` shows for the page at `currentPath`. */
export function docsLayoutCrumbs(
	docs: Docs,
	options: DocsLayoutOptions,
	currentPath: string | undefined,
): readonly DocsCrumb[] {
	return options.crumbs
		? options.crumbs(currentPath)
		: buildDocsCrumbs(options.nav, currentPath, {
				label: docs.labels.docs,
				...(options.home ? { home: options.home } : {}),
			});
}

function renderSlots(docs: Docs, slots: DocsShellSlotRenderers = {}, searchIndex?: string) {
	return {
		header: slots.header?.(),
		logo: slots.logo?.(),
		afterBrand: slots.afterBrand?.(),
		search: slots.search ? (
			slots.search()
		) : docs.features.search ? (
			<DocsSearchPalette docs={docs} index={searchIndex} />
		) : null,
		banner: slots.banner?.(),
	};
}

/**
 * The Layout of a page outside the docs, such as the homepage: the site header above a centred `<main>`.
 *
 * @remarks
 * `docs` and the slots are bound here, not passed as props, since a Layout's props reach the browser and must be
 * plain data.
 */
export function docsBaseLayout(
	docs: Docs,
	options: DocsBaseLayoutOptions = {},
): (props: LayoutProps<JsxRenderable> & { class?: string }) => JsxRenderable {
	return function DocsBaseLayout({ children, class: className }) {
		return (
			<BaseLayout docs={docs} class={className} {...renderSlots(docs, options.slots)}>
				{children}
			</BaseLayout>
		);
	};
}

/**
 * The Layout of a docs page: the header with the sidebar toggle, the sidebar, the breadcrumb with Copy for LLM, the
 * article, the previous and next links and the table of contents.
 *
 * @remarks
 * `docsPage()` builds it for the docs collection; a second collection builds its own with its `nav`, `sidebarId`
 * and `crumbs`. The page passes {@link DocsPageLayoutProps}; `docs`, the nav and the slots are bound here, since a
 * Layout's props reach the browser and must be plain data.
 */
export function docsLayout(
	docs: Docs,
	options: DocsLayoutOptions,
): (props: LayoutProps<JsxRenderable> & DocsPageLayoutProps) => JsxRenderable {
	return function DocsPageLayout({ children, currentPath, markdownTwin }) {
		const slots = options.slots ?? {};
		return (
			<DocsLayout
				docs={docs}
				nav={options.nav}
				currentPath={currentPath}
				crumbs={docsLayoutCrumbs(docs, options, currentPath)}
				sidebarId={options.sidebarId}
				toc={options.toc}
				{...renderSlots(docs, slots, options.searchIndex)}
				sidebarFooter={slots.sidebarFooter?.()}
				afterArticle={slots.afterArticle?.()}
				pageActions={markdownTwin ? <CopyForLlm llmUrl={docs.urls.href(markdownTwin)} /> : null}
			>
				{children}
			</DocsLayout>
		);
	};
}

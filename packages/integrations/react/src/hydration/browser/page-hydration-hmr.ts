import type { PageHydrationOptions, PageRoot } from './page-hydration.ts';
import { readPageDataDocument, type PageData } from '../page-data-reader.ts';
import { resolvePageComponent } from './page-hydration-module.ts';
import { refetchServerRender } from './server-document.ts';

type PageWindowRuntime = {
	navigation?: {
		getOwnerState?: () => { owner: string };
		reloadCurrentPage?: (options: Record<string, unknown>) => Promise<void> | void;
	};
	react?: { pageRoot?: PageRoot | null; mountGeneration?: number };
	page?: {
		module: string;
		props: Record<string, unknown>;
		tiers?: readonly Record<string, unknown>[];
		document?: Document;
	};
};

type PageStateSetter = (options: Pick<PageHydrationOptions, 'pageModuleUrl'>, pageData: PageData) => void;

type PageWindow = Window & { __ECO_PAGES__?: PageWindowRuntime };

/**
 * Numbers the updates so the newest one wins.
 *
 * @remarks
 * An update awaits an import and, without a router, a fetch, and the HMR client does not queue the next message.
 * Two saves in a row can finish out of order; an update that finds a newer one started drops itself.
 */
let latestUpdate = 0;

function getRuntime(): PageWindowRuntime {
	return ((window as PageWindow).__ECO_PAGES__ ??= {});
}

function isCurrentMountGeneration(generation: number): boolean {
	return (getRuntime().react?.mountGeneration ?? 0) === generation;
}

/**
 * @remarks
 * A layout module has one URL, so an unchanged layout is the same function in both page versions.
 */
function haveSameLayouts(current: readonly unknown[], next: readonly unknown[]): boolean {
	return current.length === next.length && current.every((layout, index) => layout === next[index]);
}

async function applyRouterHmrUpdate<TRouter>(
	options: PageHydrationOptions<TRouter>,
	newUrl: string,
	currentPage: unknown,
	nextPage: unknown,
): Promise<boolean> {
	if (!options.hasRouter || getRuntime().navigation?.getOwnerState?.().owner !== 'react-router') {
		return false;
	}

	const currentLayouts = options.hmr.getLayouts?.(currentPage) ?? [];
	const nextLayouts = options.hmr.getLayouts?.(nextPage) ?? [];
	await getRuntime().navigation?.reloadCurrentPage?.({
		clearCache: !haveSameLayouts(currentLayouts, nextLayouts),
		moduleUrl: newUrl,
		source: 'react-router',
	});
	console.log(`[ecopages] ${options.isMdx ? 'MDX' : 'React'} component updated via router`);
	return true;
}

/**
 * Renders the new Page from the server render of the current URL, which a direct update refetches since no router
 * does ({@link refetchServerRender}).
 *
 * @remarks
 * The refetched document serves three things:
 * - its head, merged before the render, since an edit can change the Page's Dependencies;
 * - the server HTML of the Page's Foreign Subtrees, which their boundaries read. An edit can change a Foreign Child's
 *   props, so the boundary has no HTML in the live document, and the live boundary of a hydrated custom element no
 *   longer holds its declarative shadow root. The parsed document keeps the `<template shadowrootmode>` of each, as a
 *   client navigation's does;
 * - the Page's props, and its module URL when the page data carries one, since an edit can change what `props`
 *   returns and the live `__ECO_PAGE_DATA__` still holds the old values.
 *
 * A head that cannot change in place reloads the document. A failed refetch keeps the page and shows its error, so
 * the update is not applied and the next edit retries it.
 */
async function applyDirectHmrRender<TRouter>(
	options: PageHydrationOptions<TRouter>,
	nextPage: unknown,
	setPageState: PageStateSetter,
	generation: number,
	isSuperseded: () => boolean,
): Promise<void> {
	const isStale = () => !getRuntime().react?.pageRoot || !isCurrentMountGeneration(generation) || isSuperseded();
	if (isStale()) return;
	const refetch = await refetchServerRender();
	if (refetch.status === 'reload') {
		window.location.reload();
		return;
	}
	const activeRoot = getRuntime().react?.pageRoot;
	if (refetch.status !== 'applied' || !activeRoot || isStale()) return;
	const pageData = readPageDataDocument<TRouter>(refetch.document);
	setPageState(options, pageData);
	const runtime = getRuntime();
	if (runtime.page) runtime.page.document = refetch.document;
	activeRoot.render(options.createTree(nextPage, pageData));
	console.log(`[ecopages] ${options.isMdx ? 'MDX' : 'React'} component updated`);
}

/**
 * Imports and applies one HMR page update.
 */
export async function handlePageHmr<TRouter>(
	options: PageHydrationOptions<TRouter>,
	newUrl: string,
	generation: number,
	setPageState: PageStateSetter,
): Promise<void> {
	if (!isCurrentMountGeneration(generation)) return;
	const update = ++latestUpdate;
	const isSuperseded = () => update !== latestUpdate;
	try {
		const newModule = (await import(/* @vite-ignore */ newUrl)) as Record<string, unknown>;
		if (!isCurrentMountGeneration(generation) || isSuperseded()) return;
		const nextPage = resolvePageComponent(newModule, options.normalizePageConfig);
		const currentPage = options.Page;
		options.Page = nextPage;

		if (await applyRouterHmrUpdate(options, newUrl, currentPage, nextPage)) {
			return;
		}

		await applyDirectHmrRender(options, nextPage, setPageState, generation, isSuperseded);
	} catch (error) {
		console.error(`[ecopages] Failed to hot-reload ${options.isMdx ? 'MDX' : 'React'} component:`, error);
	}
}

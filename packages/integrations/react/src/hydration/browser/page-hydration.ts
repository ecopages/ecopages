/**
 * Browser-side React page lifecycle.
 *
 * @remarks
 * A static bootstrap module (`@ecopages/react/page-bootstrap`, or a router's) calls {@link bootPage} with its React
 * runtime and the way it builds the tree. This module reads the page data, imports the Page module it names, and
 * owns document state, navigation ownership, cleanup, and HMR. Nothing is generated per Page.
 */

export type PageRoot = {
	render: (tree: ReactNode) => void;
	unmount: () => void;
};

export type PageHydrateRootOptions = {
	identifierPrefix?: string;
	onRecoverableError?: (error: unknown) => void;
	onUncaughtError?: (error: unknown, errorInfo: { componentStack?: string | null }) => void;
};

/**
 * What the page lifecycle needs from React DOM.
 *
 * @remarks
 * Declared so that `react-dom/client`'s own `hydrateRoot` satisfies it, and a bootstrap passes
 * `{ hydrateRoot }` as it is.
 */
export type PageReactRuntime = {
	hydrateRoot: (target: HTMLElement, tree: ReactNode, options?: PageHydrateRootOptions) => PageRoot;
};

export type { PageData };

import { liftLazyTriggers } from './lazy-triggers.ts';
import { copyFieldValues } from './field-values.ts';
import { createElement, useEffect, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { getEcoNavigationRuntime, registerRerunScript, setActivePageModule } from '@ecopages/core/client';
import type { recoverRefusedImport, registerHmrHandler } from '@ecopages/core/dev-client';
import { ECO_HYDRATED_ATTRIBUTE, PAGE_BOOTSTRAP_SCRIPT_ID } from '../../bundling/bootstrap-package-paths.ts';
import { recordHydrationTiming, startHydrationClock } from './hydration-clock.ts';
import { readPageDataDocument, type PageData } from '../page-data-reader.ts';
import { takePageRootId } from '../page-root-id.ts';
import { resolvePageComponent } from './page-hydration-module.ts';
import {
	bumpMountGeneration,
	cleanupPageRoot,
	clearPageState,
	getMountGeneration,
	getPageHmr,
	getPageRoot,
	setCleanupPageRoot,
	setPageHmr,
	setPageHmrUnregister,
	setPageRoot,
	setPageState,
} from './page-runtime.ts';

/**
 * How a bootstrap builds the tree of the Page whose module the page data names.
 *
 * @remarks
 * `TRouter` is the type of the options the bootstrap's router adapter serializes, which `data.router` carries.
 */
export type PageBootstrapOptions<TRouter = unknown> = {
	runtime: PageReactRuntime;
	/** Builds the tree of `Page` from the page data of the document, or of the fetched one on a direct HMR update. */
	createTree: (Page: unknown, data: PageData<TRouter>) => ReactNode;
	/** Whether a router owns client navigation. */
	hasRouter?: boolean;
	/** The layouts of a Page, which a router reads to decide whether an HMR update keeps them mounted. */
	getLayouts?: (Page: unknown) => readonly unknown[];
	/** Prepares the `config` an MDX module exports beside its component. */
	normalizePageConfig?: (config: unknown) => void;
};

/** One activation of a Page: the module the page data named and what the lifecycle needs from it. */
export type PageHydrationOptions<TRouter = unknown> = {
	pageModuleUrl: string;
	Page: unknown;
	runtime: PageReactRuntime;
	createTree: (Page: unknown, data: PageData<TRouter>) => ReactNode;
	hasRouter: boolean;
	isMdx: boolean;
	normalizePageConfig?: (config: unknown) => void;
	/** What a hot update of the Page needs, once development turns hot updates on ({@link enablePageHmr}). */
	hmr: {
		importPath: string;
		getLayouts?: (Page: unknown) => readonly unknown[];
	};
};

/**
 * Publishes the current module URL and props for router/navigation consumers, and the server document `pageData`
 * was read from when it is not the live one, such as the render a direct HMR update refetched.
 */
function publishPageState(
	options: Pick<PageHydrationOptions, 'pageModuleUrl'>,
	pageData: PageData,
	serverDocument?: Document,
): void {
	const moduleUrl = pageData.moduleUrl || options.pageModuleUrl;
	setActivePageModule(moduleUrl);
	setPageState({
		module: moduleUrl,
		props: pageData.props,
		...(pageData.tiers && { tiers: pageData.tiers }),
		...(serverDocument && { document: serverDocument }),
	});
}

/**
 * Unmounts a page root when it is still mounted.
 *
 * @remarks
 * React may already have unmounted the root for an uncaught error before
 * cleanup runs.
 */
function unmountPageRoot(root: PageRoot | null | undefined): void {
	try {
		root?.unmount();
	} catch {
		return;
	}
}

/**
 * Invalidates pending HMR updates, releases the page root, and hands navigation
 * ownership back to the document runtime.
 */
function releasePageRoot(): void {
	bumpMountGeneration();
	const root = getPageRoot();
	setPageRoot(null);
	getPageHmr()?.clearRootFailure();
	setPageHmrUnregister();
	getEcoNavigationRuntime().releaseOwnership('react-router');
	clearPageState();
	setActivePageModule(undefined);
	document.body.removeAttribute(ECO_HYDRATED_ATTRIBUTE);
	unmountPageRoot(root);
}

/** Registers React Router as the page navigation owner when this page uses it. */
function registerRouterOwnership(options: Pick<PageHydrationOptions, 'hasRouter'>): void {
	if (!options.hasRouter) return;
	const navigation = getEcoNavigationRuntime();
	const ownerState = navigation.getOwnerState();
	if (ownerState.owner === 'react-router' && ownerState.canHandleSpaNavigation) return;
	navigation.register({
		owner: 'react-router',
		cleanupBeforeHandoff: cleanupPageRoot,
	});
	navigation.claimOwnership('react-router');
}

/** Publishes the page state of a Page, from its page data and the server document that data was read from. */
export type PageStateSetter = (
	options: Pick<PageHydrationOptions, 'pageModuleUrl'>,
	pageData: PageData,
	serverDocument?: Document,
) => void;

/** Applies one hot update of a Page; see `handlePageHmr` in `page-hydration-hmr.ts`. */
export type PageHmrHandler = <TRouter>(
	options: PageHydrationOptions<TRouter>,
	newUrl: string,
	generation: number,
	setPageState: PageStateSetter,
) => Promise<void>;

/** What development hands page hydration to give its Pages hot updates; see `page-hmr-setup.ts`. */
export type PageHmr = {
	handleUpdate: PageHmrHandler;
	registerHandler: typeof registerHmrHandler;
	recoverRefusedImport: typeof recoverRefusedImport;
	/** Records that the Page root failed and waits for a render, once an uncaught error put its server HTML back. */
	markRootFailed: () => void;
	/** Clears that record, once the Page root renders a tree or is released. */
	clearRootFailure: () => void;
	/** Reports the lazy triggers whose element hydration replaced. */
	reportReplacedLazyTriggers: (triggerIds: string[]) => void;
};

/**
 * Turns on hot updates for the Pages this module activates, and returns the function that turns them off.
 *
 * @internal
 *
 * @remarks
 * Only `@ecopages/react/page-hmr-setup`, the script development links ahead of the bootstraps, calls it, so the HMR
 * handler, the refetch, the head merge and the overlay code are no part of a production build: nothing this module
 * imports reaches them. Turning hot updates on also keeps the root after an uncaught error and marks it failed
 * until it renders again (see `mount`).
 */
export function enablePageHmr(hmr: PageHmr): () => void {
	setPageHmr(hmr);
	return () => {
		if (getPageHmr() === hmr) {
			setPageHmr();
			setPageHmrUnregister();
		}
	};
}

/**
 * Registers HMR before the page mounts and binds it to this page generation, once hot updates are on.
 *
 * @remarks
 * An update can start before cleanup and finish after it. Capturing the generation here makes such a callback
 * inert once its page is cleaned up, including one that resumes only after another page has mounted.
 * Reactivation renews this binding for the new generation.
 */
function registerHmr<TRouter>(options: PageHydrationOptions<TRouter>): void {
	const pageHmr = getPageHmr();
	if (!pageHmr) return;
	const { handleUpdate, registerHandler } = pageHmr;
	const generation = getMountGeneration();
	setPageHmrUnregister(
		registerHandler(options.hmr.importPath, (newUrl) =>
			handleUpdate(options, newUrl, generation, publishPageState),
		),
	);
}

/**
 * Returns the target's children that were not there before `hydrateRoot`.
 *
 * @remarks
 * Call it before unmounting: unmounting a root React already tore down clears
 * the body, sparing only scripts, styles and stylesheet links.
 */
function findAddedNodes(target: HTMLElement, serverNodes: Node[]): Node[] {
	return Array.from(target.childNodes).filter((node) => !serverNodes.includes(node));
}

/**
 * Puts the server children back in their original order, followed by `addedNodes`.
 *
 * @remarks
 * A server child still attached (React spares scripts, styles and stylesheet
 * links when it clears the body) stays as is, so a stylesheet is not fetched
 * again; every other one comes back as its pre-`hydrateRoot` clone.
 */
function restoreChildNodes(target: HTMLElement, serverNodes: Node[], serverClones: Node[], addedNodes: Node[]): void {
	target.replaceChildren(
		...serverNodes.map((node, index) => (node.parentNode === target ? node : serverClones[index]!)),
		...addedNodes,
	);
}

/** The path and query of the document, without the fragment, which does not change the Page. */
function currentDocumentUrl(): string {
	return `${window.location.pathname}${window.location.search}`;
}

/** Logs the component stack that React's default uncaught error reporter would print. */
function logUncaughtError(error: unknown, componentStack: string | null | undefined): void {
	const message = error instanceof Error ? error.message : String(error);
	console.error(`[ecopages] Uncaught error in the React Page: ${message}${componentStack ?? ''}`);
}

/**
 * @remarks The Page tree's effects run first, so its router can register before the marker is visible.
 */
function PageCommit({
	target,
	restoreTriggers,
	children,
}: {
	target: HTMLElement;
	restoreTriggers: () => void;
	children?: ReactNode;
}): ReactNode {
	useEffect(() => {
		restoreTriggers();
		target.setAttribute(ECO_HYDRATED_ATTRIBUTE, 'true');
		return () => target.removeAttribute(ECO_HYDRATED_ATTRIBUTE);
	}, [target, restoreTriggers]);
	return children;
}

/**
 * Hydrates the page, or re-renders it when a root already exists.
 *
 * @remarks
 * The root is recorded at once, so rerun scripts and DOM-ready callbacks that arrive
 * together cannot call `hydrateRoot` twice for document.body: the second sees
 * the root of the first.
 *
 * The first render is a synchronous one. `hydrateRoot` alone leaves it to a later task, and `unmount()` does not
 * cancel it: a navigation that releases the Page before then would have its new body cleared by that render.
 * `flushSync` runs it in this task, and `unmount()` itself finishes one that waits for data. It runs in a microtask,
 * after the one in which the script injector lets go of the elements whose triggers were lifted.
 *
 * React tears the root down after any uncaught error, such as a `React.lazy`
 * chunk that never loads with no Page-level error boundary, and would leave the
 * body empty. This snapshots the target before `hydrateRoot` and puts that
 * server HTML back on a microtask after `onUncaughtError`, so the Page stays
 * readable but not interactive. What the visitor filled in is taken from the
 * nodes React removed ({@link copyFieldValues}). Without hot updates the root is released, and
 * `React.lazy` caches a rejection, so nothing is retried. With them, in
 * development, the root stays and is marked failed (`markRootFailed`), so the
 * next update renders into it: React Refresh cannot retry a root `hydrateRoot`
 * created, so the refresh handler hands the update to the Page update, which
 * renders the new Page, replacing the restored HTML, with no reload.
 *
 * Restore is not limited to hydration itself: it covers any uncaught error on
 * the first-loaded Page until `root.render` (a rerun or HMR update), `unmount`
 * or a change of URL disarms it, so a stale snapshot cannot come back. The
 * router changes Pages inside the same root, so the URL is what shows it has
 * navigated; after that a Page render error becomes a full navigation, and an
 * error outside the Page leaves React's own handling.
 *
 * Providing `onUncaughtError` replaces React's default reporter, so it still
 * calls `reportError` and logs the component stack.
 */
function mount<TRouter>(options: PageHydrationOptions<TRouter>): void {
	const pageData = readPageDataDocument<TRouter>();
	publishPageState(options, pageData);

	const activeRoot = getPageRoot();
	if (activeRoot) {
		if (!options.hasRouter) {
			activeRoot.render(options.createTree(options.Page, pageData));
		}
		return;
	}

	startHydrationClock();
	const target = document.body;
	const serverNodes = Array.from(target.childNodes);
	const serverClones = serverNodes.map((node) => node.cloneNode(true));
	const serverUrl = currentDocumentUrl();
	let allowRestore = true;
	let released = false;

	const restoreServerHtml = () => {
		if (!allowRestore || currentDocumentUrl() !== serverUrl) return;
		allowRestore = false;
		const addedNodes = findAddedNodes(target, serverNodes);
		target.removeAttribute(ECO_HYDRATED_ATTRIBUTE);
		const pageHmr = getPageHmr();
		if (pageHmr) {
			pageHmr.markRootFailed();
		} else {
			cleanupPageRoot();
		}
		copyFieldValues(serverNodes, serverClones);
		restoreChildNodes(target, serverNodes, serverClones, addedNodes);
	};

	const restoreTriggers = liftLazyTriggers(target, getPageHmr()?.reportReplacedLazyTriggers);
	const withCommitMarker = (children: ReactNode) => createElement(PageCommit, { target, restoreTriggers }, children);
	const identifierPrefix = takePageRootId();
	let tree = options.createTree(options.Page, pageData);
	let root: ReturnType<typeof options.runtime.hydrateRoot> | undefined;

	setPageRoot({
		render: (nextTree) => {
			allowRestore = false;
			getPageHmr()?.clearRootFailure();
			tree = nextTree;
			root?.render(withCommitMarker(tree));
		},
		unmount: () => {
			allowRestore = false;
			released = true;
			if (root) unmountPageRoot(root);
		},
	});

	queueMicrotask(() => {
		if (released) return;
		flushSync(() => {
			root = options.runtime.hydrateRoot(target, withCommitMarker(tree), {
				identifierPrefix,
				onRecoverableError: (error) => {
					if (!released) console.warn('[ecopages] Hydration error:', error);
				},
				onUncaughtError: (error, errorInfo) => {
					reportError(error);
					logUncaughtError(error, errorInfo.componentStack);
					queueMicrotask(restoreServerHtml);
				},
			});
		});
		recordHydrationTiming();
	});
}

/**
 * Registers the lifecycle of a loaded Page, and mounts it.
 */
export function startPageHydration<TRouter>(options: PageHydrationOptions<TRouter>): void {
	setCleanupPageRoot(releasePageRoot);
	registerRouterOwnership(options);
	registerHmr(options);
	mount(options);
}

/**
 * Reads the page data of the live document and imports the Page module it names.
 *
 * @remarks
 * A navigation keeps the bootstrap tag, so the bootstrap can run once the visitor is on a page React does not hydrate.
 * That page has no page data. Page data without `moduleUrl` is a defect.
 *
 * @returns `undefined` when the document has no page data, or when a navigation replaced the Page while its module
 * loaded: hydrating it then would put it over the Page the visitor is on, and recovering from a refused module would
 * reload that Page.
 */
async function loadPage<TRouter>(
	options: PageBootstrapOptions<TRouter>,
): Promise<PageHydrationOptions<TRouter> | undefined> {
	if (!document.getElementById('__ECO_PAGE_DATA__')) return undefined;
	const data = readPageDataDocument<TRouter>();
	if (!data.moduleUrl) {
		throw new Error(
			'[ecopages] __ECO_PAGE_DATA__ names no Page module (`moduleUrl`), so the Page cannot hydrate. The React renderer writes that script; check that nothing replaces it.',
		);
	}

	const { moduleUrl } = data;
	const wasLeft = () => readPageDataDocument().moduleUrl !== moduleUrl;
	const module = (await import(/* @vite-ignore */ moduleUrl).catch(async (error: unknown) => {
		if (wasLeft()) return undefined;
		await getPageHmr()?.recoverRefusedImport(moduleUrl);
		throw error;
	})) as Record<string, unknown> | undefined;
	if (module === undefined || wasLeft()) return undefined;
	const Page = resolvePageComponent(module, options.normalizePageConfig);
	return {
		pageModuleUrl: moduleUrl,
		Page,
		runtime: options.runtime,
		createTree: options.createTree,
		hasRouter: options.hasRouter ?? false,
		isMdx: Boolean(module.config),
		normalizePageConfig: options.normalizePageConfig,
		hmr: { importPath: moduleUrl, getLayouts: options.getLayouts },
	};
}

/**
 * Hydrates the Page the document's page data names, whenever the Page bootstrap tag is present.
 *
 * @remarks
 * The bootstrap tag has one src and one id on every Page, so the rerun a client navigation triggers reads the
 * page data again and imports that Page's module. It restores lifecycle registration, router ownership, and HMR
 * generation binding every time. A failure to load is reported once and leaves the server HTML as it is.
 *
 * @param options - The React runtime and how this bootstrap builds the tree.
 */
export function bootPage<TRouter = unknown>(options: PageBootstrapOptions<TRouter>): void {
	if (!document.querySelector(`script[data-eco-script-id="${PAGE_BOOTSTRAP_SCRIPT_ID}"]`)) return;

	const activate = () => {
		loadPage(options).then((page) => {
			if (page) startPageHydration(page);
		}, reportBootstrapFailure);
	};

	registerRerunScript(PAGE_BOOTSTRAP_SCRIPT_ID, activate);
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', activate, { once: true });
	} else {
		activate();
	}
}

function reportBootstrapFailure(error: unknown): void {
	console.error('[ecopages] The React Page could not start:', error);
}

/**
 * Explicit React-router navigation outcomes and commit ordering.
 *
 * @remarks
 * Resolution (fetch → module load → spa | handoff | hard) is pure relative to
 * DOM/React side effects. The EcoRouter bridge supplies those effects and keeps
 * `isNavigating` consistent from the returned outcome terminals.
 *
 * @module
 */

import { isStaticAssetHref, isWithinBasePath } from '@ecopages/core/client';
import type { EcoNavigationDirection } from '@ecopages/core/client';
import {
	commitNavigationPage,
	ECO_PERSIST_ATTRIBUTE,
	fetchNavigationPage,
	isSameBrowserBuild,
	loadNavigationGlobalScripts,
} from '@ecopages/core/client';
import { type FetchedPageDocument, type LoadedPageModule, loadPageModuleFromDocument } from './navigation.ts';

export type NavigationDirection = EcoNavigationDirection;

type FetchedPage = NonNullable<Awaited<ReturnType<typeof fetchNavigationPage>>>;

/**
 * Terminal decision for one navigate() attempt before React/DOM commit.
 */
export type ReactNavigationOutcome =
	| { kind: 'stale' }
	| { kind: 'hard-navigation'; href: string; mode: 'assign' | 'location' }
	| {
			kind: 'spa';
			page: LoadedPageModule;
			direction: NavigationDirection;
			requestedUrl: string;
	  }
	| {
			kind: 'handoff';
			href: string;
			fetched: FetchedPageDocument;
			direction: NavigationDirection;
	  };

export type ResolveReactNavigationInput = {
	url: string;
	signal: AbortSignal;
	isStale: () => boolean;
	isPopState: boolean;
	pushHistory: boolean;
	/** Asks the server also when the page is kept. */
	fresh?: boolean;
	/** See `keepDynamicPages` of the router options. */
	keepDynamicFor?: number;
};

export type SpaCommitEffects = {
	isStale: () => boolean;
	isSuperseded: () => boolean;
	hardAssign: (href: string) => void;
	viewTransitionsEnabled: boolean;
	saveScrollPositions: () => void;
	restoreScrollPositions: (finalPath: string, isPopState: boolean) => void;
	updateHistory: (finalPath: string, requestedUrl: string, direction: NavigationDirection) => void;
	commitPageData: (
		moduleUrl: string,
		props: Record<string, unknown>,
		document: Document,
		tierProps?: LoadedPageModule['tierProps'],
	) => void;
	setCurrentPage: (page: {
		Component: LoadedPageModule['Component'];
		props: Record<string, unknown>;
		tierProps?: LoadedPageModule['tierProps'];
	}) => void;
	waitForRender: (page: {
		Component: LoadedPageModule['Component'];
		props: Record<string, unknown>;
	}) => Promise<void>;
	runInReactTransition: (update: () => void) => void;
	onCommittedPath: (finalPath: string) => void;
};

export type SpaCommitResult = 'committed' | 'stale' | 'reload-requested';

export type HandoffEffects = {
	isStale: () => boolean;
	requestHandoff: (request: {
		href: string;
		finalHref: string;
		direction: NavigationDirection;
		document: Document;
		html: string;
		isStaleSourceNavigation: () => boolean;
	}) => Promise<boolean>;
	hardAssign: (href: string) => void;
};

export type HandoffResult = 'handed-off' | 'hard-fallback' | 'stale';

function resolveDirection(isPopState: boolean, pushHistory: boolean): NavigationDirection {
	if (isPopState) {
		return 'back';
	}
	return pushHistory ? 'forward' : 'replace';
}

/**
 * Fetches the next page, or returns the outcome when it cannot be swapped in: `stale`, or a full navigation for a
 * failed fetch or a page of another browser build.
 */
async function fetchSoftNavigationPage(
	input: ResolveReactNavigationInput,
): Promise<{ page: FetchedPage } | ReactNavigationOutcome> {
	let page: FetchedPage | null;
	try {
		page = await fetchNavigationPage(input.url, {
			signal: input.signal,
			bypassCache: input.fresh,
			keepDynamicFor: input.keepDynamicFor,
		});
	} catch (error) {
		if (!(error instanceof DOMException && error.name === 'AbortError')) {
			console.error('[EcoRouter] Navigation failed:', error);
		}
		return input.isStale() ? { kind: 'stale' } : { kind: 'hard-navigation', href: input.url, mode: 'location' };
	}
	if (input.isStale()) {
		return { kind: 'stale' };
	}
	if (!page || !isSameBrowserBuild(page.document)) {
		return { kind: 'hard-navigation', href: input.url, mode: 'location' };
	}
	return { page };
}

/**
 * Resolves fetch + module discovery into an explicit navigation outcome.
 *
 * @remarks
 * A static asset or a URL outside the app's `basePath` is a full document navigation, with no fetch. A failed fetch,
 * or a page module that fails to load or import, resolves to a full document navigation unless the attempt was
 * superseded, so the link never goes dead. So does a page rendered
 * from another browser build, before any of its scripts or modules load. See `isSameBrowserBuild`.
 */
export async function resolveReactNavigation(input: ResolveReactNavigationInput): Promise<ReactNavigationOutcome> {
	const url = new URL(input.url, window.location.origin);
	if (isStaticAssetHref(input.url) || !isWithinBasePath(url.pathname)) {
		return {
			kind: 'hard-navigation',
			href: url.href,
			mode: 'assign',
		};
	}

	const fetched = await fetchSoftNavigationPage(input);
	if ('kind' in fetched) {
		return fetched;
	}
	const { page: sharedPage } = fetched;
	const finalPath = sharedPage.finalUrl.pathname + sharedPage.finalUrl.search + sharedPage.finalUrl.hash;
	const fetchedPage: FetchedPageDocument = {
		doc: sharedPage.document,
		finalPath,
		html: sharedPage.html,
	};

	if (!(await loadNavigationGlobalScripts(sharedPage.document))) {
		console.error('[EcoRouter] Failed to load a global script of the next page.');
		return input.isStale() ? { kind: 'stale' } : { kind: 'hard-navigation', href: input.url, mode: 'location' };
	}
	if (input.isStale()) {
		return { kind: 'stale' };
	}

	let page: LoadedPageModule | null;
	try {
		page = await loadPageModuleFromDocument(sharedPage.document, finalPath);
	} catch (error) {
		console.error('[EcoRouter] Failed to load the page module:', error);
		return input.isStale() ? { kind: 'stale' } : { kind: 'hard-navigation', href: input.url, mode: 'location' };
	}
	if (input.isStale()) {
		return { kind: 'stale' };
	}

	const direction = resolveDirection(input.isPopState, input.pushHistory);

	if (page) {
		return {
			kind: 'spa',
			page,
			direction,
			requestedUrl: input.url,
		};
	}

	return {
		kind: 'handoff',
		href: input.url,
		fetched: fetchedPage,
		direction,
	};
}

/**
 * Applies the shared navigation pipeline with React's page render as its swap.
 *
 * @remarks
 * React bootstrap scripts are excluded because the router already loaded and
 * adapted the page module before it reaches this commit.
 */
export async function applySpaNavigation(
	outcome: Extract<ReactNavigationOutcome, { kind: 'spa' }>,
	effects: SpaCommitEffects,
	options: { skipViewTransition: boolean; isPopState: boolean },
): Promise<SpaCommitResult> {
	const { page, requestedUrl } = outcome;
	const navigationUrl = new URL(page.finalPath, window.location.origin);
	const nextPage = {
		Component: page.Component,
		props: page.props,
		tierProps: page.tierProps,
	};

	return await commitNavigationPage({
		url: navigationUrl,
		direction: outcome.direction,
		newDocument: page.doc,
		isStale: effects.isStale,
		isSuperseded: effects.isSuperseded,
		viewTransitionsEnabled: !options.skipViewTransition && effects.viewTransitionsEnabled,
		persistAttribute: ECO_PERSIST_ATTRIBUTE,
		includeBodyScripts: false,
		skipScriptActivation: isReactRouterHydrationScript,
		onReloadRequested: () => effects.hardAssign(navigationUrl.href),
		beforeCommit: () => {
			effects.saveScrollPositions();
			effects.updateHistory(page.finalPath, requestedUrl, outcome.direction);
		},
		swap: async () => {
			const renderPromise = effects.waitForRender(nextPage);
			effects.runInReactTransition(() => {
				effects.commitPageData(page.moduleUrl, page.props, page.doc, page.tierProps);
				effects.setCurrentPage(nextPage);
			});
			await renderPromise;
			return !effects.isStale();
		},
		afterSwap: () => {
			effects.onCommittedPath(page.finalPath);
			effects.restoreScrollPositions(page.finalPath, options.isPopState);
		},
	});
}

/** The Page bootstrap tag hydrates the first Page only; the router imports every later Page itself. */
function isReactRouterHydrationScript(script: HTMLScriptElement): boolean {
	return script.hasAttribute('data-eco-page-bootstrap');
}

/**
 * Hands a non-React document to the shared coordinator, or hard-navigates.
 */
export async function applyHandoffNavigation(
	outcome: Extract<ReactNavigationOutcome, { kind: 'handoff' }>,
	effects: HandoffEffects,
): Promise<HandoffResult> {
	if (effects.isStale()) {
		return 'stale';
	}

	const handled = await effects.requestHandoff({
		href: outcome.href,
		finalHref: outcome.fetched.finalPath,
		direction: outcome.direction,
		document: outcome.fetched.doc,
		html: outcome.fetched.html,
		isStaleSourceNavigation: effects.isStale,
	});

	if (!handled) {
		effects.hardAssign(outcome.fetched.finalPath);
		return 'hard-fallback';
	}

	return 'handed-off';
}

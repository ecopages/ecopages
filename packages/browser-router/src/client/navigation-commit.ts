import { getEcoNavigationRuntime } from '@ecopages/core/client';
import type { EcoNavigationEvent } from '@ecopages/core/client';
import { commitNavigationPage } from '@ecopages/core/client';
import { manageWindowScroll } from '@ecopages/core/client';
import { morphBody, recordInitialServerMarkup, type ServerMarkup } from './dom/body-morpher.ts';
import type { PrefetchManager } from './services/prefetch-manager.ts';
import type { EcoRouterOptions } from './types.ts';
import { syncDocumentElementAttributes } from './document-element-sync.ts';

export type NavigationCommitOptions = {
	isStaleNavigation?: () => boolean;
	isSupersededNavigation?: () => boolean;
	allowFullDocumentFallback?: boolean;
	/** Set when the router reloads the current page; ignored when the response ends on another URL. */
	reload?: boolean;
};

/**
 * Releases the client state of another runtime that owns the live document, whichever runtime the incoming one names.
 *
 * @remarks
 * The owner is read when the body is about to be replaced and not when the navigation starts: a visitor can leave a
 * React Page while it hydrates, and it may take the document while the navigation prepares or the browser captures the
 * page. The incoming document may name the same owner, but its body still replaces the one the owner rendered into, and
 * a React root left mounted would hold elements that are no longer in the document.
 *
 * A runtime that fails to release is logged and the swap goes on: the page it held is going away.
 */
function releaseLiveOwner(): void {
	const navigationRuntime = getEcoNavigationRuntime();
	const { owner } = navigationRuntime.getOwnerState();
	if (owner === 'none' || owner === 'browser-router') return;
	try {
		navigationRuntime.cleanupOwner(owner);
	} catch (error) {
		console.error('[ecopages] Releasing the outgoing page failed:', error);
	}
}

function isSameDocumentUrl(left: URL, right: URL): boolean {
	return left.origin === right.origin && left.pathname === right.pathname && left.search === right.search;
}

/**
 * Commits a fetched document into the live page and dispatches navigation lifecycle events.
 */
export class NavigationCommit {
	private readonly prefetchManager: PrefetchManager | null;
	private readonly options: Required<EcoRouterOptions>;
	private serverMarkup: ServerMarkup | undefined;

	constructor(prefetchManager: PrefetchManager | null, options: Required<EcoRouterOptions>) {
		this.prefetchManager = prefetchManager;
		this.options = options;
	}

	/**
	 * Starts tracking the server markup of each body element, so a reload of the current URL keeps the elements
	 * whose markup did not change.
	 *
	 * @remarks
	 * Off until development HMR asks for it, so production navigations do no copying. The current body is the
	 * first baseline.
	 */
	trackServerMarkup(): void {
		if (this.serverMarkup) return;
		this.serverMarkup = new WeakMap();
		recordInitialServerMarkup(this.serverMarkup);
	}

	async commit(
		url: URL,
		direction: EcoNavigationEvent['direction'],
		newDocument: Document,
		options: NavigationCommitOptions = {},
	): Promise<boolean> {
		const allowFullDocumentFallback = options.allowFullDocumentFallback ?? true;
		const previousUrl = new URL(window.location.href);
		const reload = options.reload === true && isSameDocumentUrl(url, previousUrl);
		const navigationRuntime = getEcoNavigationRuntime();
		const isStaleNavigation = options.isStaleNavigation ?? (() => false);
		const result = await commitNavigationPage({
			url,
			direction,
			newDocument,
			isStale: isStaleNavigation,
			isSuperseded: options.isSupersededNavigation,
			viewTransitionsEnabled: this.options.viewTransitions,
			persistAttribute: this.options.persistAttribute,
			onReloadRequested: () => {
				if (allowFullDocumentFallback && !isStaleNavigation()) this.options.reloadDocument(url.href);
			},
			beforeCommit: () => {
				if (this.options.updateHistory && direction === 'forward') {
					window.history.pushState({}, '', url.href);
				} else if (direction === 'replace') {
					window.history.replaceState({}, '', url.href);
				}
			},
			releaseOutgoingPage: releaseLiveOwner,
			swap: () => {
				syncDocumentElementAttributes(document, newDocument, this.options.documentElementAttributesToSync);
				morphBody(newDocument, this.options.persistAttribute, { serverMarkup: this.serverMarkup, reload });
			},
			onSwapped: () => {
				navigationRuntime.adoptDocumentOwner(newDocument, 'browser-router');
			},
			afterSwap: () =>
				manageWindowScroll(url, previousUrl, {
					scrollBehavior: this.options.scrollBehavior,
					smoothScroll: this.options.smoothScroll,
				}),
			afterLifecycle: () => {
				this.prefetchManager?.observeLinks();
				this.prefetchManager?.markVisited(url.href);
			},
		});

		return result === 'committed';
	}
}

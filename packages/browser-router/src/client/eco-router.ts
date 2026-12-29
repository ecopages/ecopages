/**
 * Client-side router for Ecopages with morphdom-based DOM diffing.
 * @module eco-router
 */

import type { EcoNavigationEvent } from '@ecopages/core/client';
import {
	answerUnheardTraversal,
	getEcoNavigationRuntime,
	recordServerHead,
	schedulePageLoad,
} from '@ecopages/core/client';
import {
	getAnchorFromNavigationEvent,
	isStaticAssetHref,
	recoverPendingNavigationHref,
	type EcoPendingNavigationIntent,
} from '@ecopages/core/client';
import {
	type EcoFragmentClick,
	getFragmentClick,
	getLinkNavigationDecision,
	getNavigableHrefFromClick,
	getNavigableHrefFromSubmit,
	isFragmentPopState,
} from '@ecopages/core/client';
import { decideQueuedNavigationReplay, isWithinBasePath } from '@ecopages/core/client';
import { clearActiveRouter, getActiveRouter, setActiveRouter } from './active-router.ts';
import { DEFAULT_DOCUMENT_ELEMENT_ATTRIBUTES_TO_SYNC, DEFAULT_OPTIONS, type EcoRouterOptions } from './types.ts';
import { PrefetchManager } from './services/prefetch-manager.ts';
import { NavigationCommit } from './navigation-commit.ts';
import { runPerformNavigationAttempt, shouldIgnorePerformNavigationError } from './eco-router-perform-navigation.ts';

/**
 * Intercepts same-origin link clicks and performs client-side navigation
 * using morphdom for efficient DOM diffing. Supports View Transitions API.
 */
export class EcoRouter {
	private options: Required<EcoRouterOptions>;
	private unregisterNavigationRuntime: (() => void) | null = null;
	private started = false;
	private pendingNavigations = 0;
	private pendingPointerNavigation: EcoPendingNavigationIntent | null = null;
	private queuedNavigationHref: string | null = null;
	/** The URL the shown page was committed at, or the last fragment of it that the visitor followed. */
	private shownHref = '';
	private fragmentClick: EcoFragmentClick | null = null;

	private prefetchManager: PrefetchManager | null = null;
	private readonly navigationCommit: NavigationCommit;

	constructor(options: EcoRouterOptions = {}) {
		this.options = {
			...DEFAULT_OPTIONS,
			...options,
			documentElementAttributesToSync: [
				...(options.documentElementAttributesToSync ?? DEFAULT_DOCUMENT_ELEMENT_ATTRIBUTES_TO_SYNC),
			],
		};

		if (this.options.prefetch !== false) {
			this.prefetchManager = new PrefetchManager({
				...this.options.prefetch,
				reloadAttribute: this.options.reloadAttribute,
				linkSelector: this.options.linkSelector,
			});
		}

		this.handleClick = this.handleClick.bind(this);
		this.handleSubmit = this.handleSubmit.bind(this);
		this.handlePointerDown = this.handlePointerDown.bind(this);
		this.handlePopState = this.handlePopState.bind(this);

		this.navigationCommit = new NavigationCommit(this.prefetchManager, this.options);
	}

	private getRecoveredPointerHref(): string | null {
		const href = recoverPendingNavigationHref(
			this.pendingPointerNavigation,
			this.pendingNavigations > 0,
			performance.now(),
		);

		if (!href) {
			this.pendingPointerNavigation = null;
		}

		return href;
	}

	private isAnotherNavigationRuntimeActive(): boolean {
		const ownerState = getEcoNavigationRuntime().getOwnerState();
		return (
			ownerState.owner !== 'none' && ownerState.owner !== 'browser-router' && ownerState.canHandleSpaNavigation
		);
	}

	/**
	 * Starts the router and begins intercepting navigation.
	 *
	 * Attaches click handlers for links, submit handlers for GET forms and popstate handlers for browser
	 * back/forward buttons. Also starts the prefetch manager if configured, and records the server head
	 * (`recordServerHead`), so a navigation keeps the head elements the page inserts at runtime.
	 */
	public start(): void {
		if (this.started) {
			return;
		}

		recordServerHead();
		this.shownHref = window.location.href;
		const navigationRuntime = getEcoNavigationRuntime();
		navigationRuntime.cancelCurrentNavigationTransaction();
		this.pendingNavigations = 0;
		this.queuedNavigationHref = null;
		this.pendingPointerNavigation = null;

		document.addEventListener('pointerdown', this.handlePointerDown, true);
		document.addEventListener('click', this.handleClick, true);
		document.addEventListener('submit', this.handleSubmit);
		window.addEventListener('popstate', this.handlePopState);
		this.prefetchManager?.start();
		this.unregisterNavigationRuntime?.();
		this.unregisterNavigationRuntime = navigationRuntime.register({
			owner: 'browser-router',
			persistAttribute: this.options.persistAttribute,
			navigate: async (request) => {
				await this.performNavigation(
					new URL(request.href, window.location.origin),
					request.direction ?? 'forward',
				);
				return true;
			},
			handoffNavigation: async (request) => {
				const { isStaleNavigation, isSupersededNavigation, complete } = this.beginNavigationTransaction();
				if (isStaleNavigation()) return true;
				const url = new URL(request.finalHref ?? request.href, window.location.origin);
				try {
					const committed = await this.navigationCommit.commit(
						url,
						request.direction ?? 'forward',
						request.document,
						{ isStaleNavigation, isSupersededNavigation },
					);
					if (committed) this.shownHref = window.location.href;
				} catch (error) {
					if (!shouldIgnorePerformNavigationError(error, isStaleNavigation)) {
						console.error('[ecopages] Navigation failed:', error);
						this.options.reloadDocument(url.href);
					}
				} finally {
					complete();
				}
				return true;
			},
			reloadCurrentPage: async (request) => {
				if (this.pendingNavigations > 0) {
					return false;
				}

				const currentUrl = window.location.href;

				if (request?.clearCache) {
					this.prefetchManager?.invalidate(currentUrl);
				}

				return await this.performNavigation(new URL(currentUrl, window.location.origin), 'replace', {
					bypassPrefetchCache: !!request?.clearCache,
					allowFullDocumentFallback: false,
					reload: true,
				});
			},
			cleanupBeforeHandoff: () => {
				this.cancelNavigationTransaction();
			},
			enableReloadStatePreservation: () => this.navigationCommit.trackServerMarkup(),
		});
		getEcoNavigationRuntime().adoptDocumentOwner(document, 'browser-router');

		this.started = true;
		schedulePageLoad(
			document,
			{ url: new URL(window.location.href), direction: 'replace' },
			{ isSuperseded: () => !this.started },
		);
		answerUnheardTraversal((shownHref) => {
			this.shownHref = shownHref;
			this.handlePopState();
		});
	}

	/**
	 * Stops the router and cleans up all event listeners.
	 * After calling this, navigation will fall back to full page reloads.
	 */
	public stop(): void {
		if (!this.started) {
			return;
		}

		this.cancelNavigationTransaction();
		document.removeEventListener('pointerdown', this.handlePointerDown, true);
		document.removeEventListener('click', this.handleClick, true);
		document.removeEventListener('submit', this.handleSubmit);
		window.removeEventListener('popstate', this.handlePopState);
		this.prefetchManager?.stop();
		this.unregisterNavigationRuntime?.();
		this.unregisterNavigationRuntime = null;
		this.started = false;
		this.pendingPointerNavigation = null;
		this.queuedNavigationHref = null;
		this.fragmentClick = null;

		clearActiveRouter(this);
	}

	/**
	 * Programmatic navigation.
	 * Falls back to full page reload for cross-origin URLs and for URLs outside the app's `basePath`.
	 * @param href - The URL to navigate to
	 * @param options - Navigation options
	 * @param options.replace - If true, replaces the current history entry instead of pushing
	 */
	public async navigate(href: string, options: { replace?: boolean } = {}): Promise<void> {
		const url = new URL(href, window.location.origin);

		if (url.origin !== window.location.origin) {
			this.options.reloadDocument(href);
			return;
		}

		if (!isWithinBasePath(url.pathname) || isStaticAssetHref(href)) {
			this.options.reloadDocument(url.href);
			return;
		}

		await this.performNavigation(url, options.replace ? 'replace' : 'forward');
	}

	/**
	 * Manually prefetch a URL.
	 * @param href - The URL to prefetch
	 */
	public async prefetch(href: string): Promise<void> {
		if (!this.prefetchManager) {
			console.warn('[ecopages] Prefetching is disabled. Enable it in router options.');
			return;
		}
		return this.prefetchManager.prefetch(href);
	}

	/**
	 * Intercepts link clicks for client-side navigation.
	 *
	 * Filters out clicks with modifier keys (opens new tab), non-left clicks,
	 * external links, download links, and links with the reload attribute.
	 *
	 * Uses `event.composedPath()` to correctly detect clicks on anchors inside
	 * Shadow DOM boundaries (Web Components).
	 */
	private handlePointerDown(event: PointerEvent): void {
		const link = getAnchorFromNavigationEvent(event, this.options.linkSelector);
		if (!link) {
			this.pendingPointerNavigation = null;
			return;
		}

		const href = getNavigableHrefFromClick(event, link, { reloadAttribute: this.options.reloadAttribute });
		this.pendingPointerNavigation = href
			? {
					href,
					timestamp: performance.now(),
				}
			: null;

		if (href && this.pendingNavigations > 0) {
			this.queuedNavigationHref = href;
		}
	}

	private handleClick(event: MouseEvent): void {
		const link = getAnchorFromNavigationEvent(event, this.options.linkSelector);
		const decision = link
			? getLinkNavigationDecision(event, link, { reloadAttribute: this.options.reloadAttribute })
			: null;
		this.fragmentClick = link && decision ? getFragmentClick(event, link, decision, performance.now()) : null;
		const recoveredHref = decision ? null : this.getRecoveredPointerHref();
		const href = decision?.shouldIntercept ? decision.href : recoveredHref;
		this.pendingPointerNavigation = null;
		if (!href) return;
		this.interceptNavigation(event, href, true);
	}

	/**
	 * Intercepts the submission of a same-origin GET form and navigates to the URL the browser would load.
	 *
	 * @remarks
	 * Listens in the bubble phase, after the form's own `submit` listeners, so a handler that took the
	 * submission over with `preventDefault()` keeps it. The browser validates a form before it fires
	 * `submit`, so an invalid form never gets here. `getFormNavigationDecision()` in core decides which
	 * forms stay with the browser.
	 */
	private handleSubmit(event: SubmitEvent): void {
		const href = getNavigableHrefFromSubmit(event, { reloadAttribute: this.options.reloadAttribute });
		if (!href) return;
		this.interceptNavigation(event, href, false);
	}

	/**
	 * Takes over the browser's handling of a click or submission and navigates to `href`.
	 *
	 * @remarks
	 * Another runtime that owns the document is asked to navigate. Otherwise the navigation starts, or, when
	 * one is in flight, replaces it once it is cancelled. `stopPropagation` keeps a click from the listeners
	 * that follow the router's; a submission has none that need it.
	 */
	private interceptNavigation(event: Event, href: string, stopPropagation: boolean): void {
		this.queuedNavigationHref = null;
		event.preventDefault();

		if (this.isAnotherNavigationRuntimeActive()) {
			if (stopPropagation) event.stopImmediatePropagation();
			void getEcoNavigationRuntime().requestNavigation({
				href,
				direction: 'forward',
				source: 'browser-router',
			});
			return;
		}

		if (this.pendingNavigations > 0) {
			this.queuedNavigationHref = href;
			this.cancelNavigationTransaction();
			return;
		}
		void this.performNavigation(new URL(href, window.location.origin), 'forward');
	}

	/**
	 * Handles browser back/forward navigation.
	 * Triggered by the History API's popstate event.
	 *
	 * @remarks
	 * A followed fragment of the shown page is left to the browser (`isFragmentPopState`), unless a navigation is
	 * in flight, whose page would otherwise appear under this URL.
	 */
	private handlePopState(): void {
		const { fragmentClick } = this;
		this.fragmentClick = null;
		if (this.isAnotherNavigationRuntimeActive()) return;

		const { href } = window.location;
		if (
			!getEcoNavigationRuntime().hasPendingNavigationTransaction() &&
			isFragmentPopState(href, this.shownHref, fragmentClick, performance.now())
		) {
			this.shownHref = href;
			return;
		}

		void this.performNavigation(new URL(href), 'back');
	}

	private cancelNavigationTransaction(): void {
		getEcoNavigationRuntime().cancelCurrentNavigationTransaction();
	}

	private beginNavigationTransaction(): {
		isStaleNavigation: () => boolean;
		isSupersededNavigation: () => boolean;
		signal: AbortSignal;
		complete: () => void;
	} {
		const transaction = getEcoNavigationRuntime().beginNavigationTransaction();
		return {
			isStaleNavigation: () => !transaction.isCurrent(),
			isSupersededNavigation: () => transaction.isSuperseded(),
			signal: transaction.signal,
			complete: () => transaction.complete(),
		};
	}

	/**
	 * Executes the core navigation flow.
	 *
	 * Orchestrates fetching, DOM swapping, and lifecycle events:
	 *
	 * 1. **Fetch** - Retrieves HTML (from cache or network)
	 * 2. **eco:before-swap** - Allows listeners to force a full reload
	 * 3. **History update** - Updates URL before DOM swap so Web Components
	 *    see the correct URL in their `connectedCallback`
	 * 4. **Stylesheet preload** - Prevents FOUC by loading styles first
	 * 5. **DOM swap** - Morphs head/body, optionally with View Transition
	 * 6. **Lifecycle events** - Dispatches `eco:after-swap` and `eco:page-load`
	 *
	 * Falls back to a full page load when the server does not answer with a page it can swap in, and on errors,
	 * which it also logs.
	 *
	 * @param url - The target URL to navigate to
	 * @param direction - Navigation direction ('forward', 'back', or 'replace')
	 */
	private async performNavigation(
		url: URL,
		direction: EcoNavigationEvent['direction'],
		options: { bypassPrefetchCache?: boolean; allowFullDocumentFallback?: boolean; reload?: boolean } = {},
	): Promise<boolean> {
		const allowFullDocumentFallback = options.allowFullDocumentFallback ?? true;
		this.pendingNavigations++;
		const { isStaleNavigation, isSupersededNavigation, signal, complete } = this.beginNavigationTransaction();
		let queuedNavigationHref: string | null = null;
		let committed = false;

		try {
			committed = await runPerformNavigationAttempt({
				url,
				direction,
				bypassPrefetchCache: options.bypassPrefetchCache || !this.prefetchManager,
				allowFullDocumentFallback,
				reload: options.reload,
				navigationCommit: this.navigationCommit,
				reloadDocument: this.options.reloadDocument,
				isStaleNavigation,
				isSupersededNavigation,
				signal,
			});
			if (committed) this.shownHref = window.location.href;
			return committed;
		} catch (error) {
			if (shouldIgnorePerformNavigationError(error, isStaleNavigation)) {
				return false;
			}

			console.error('[ecopages] Navigation failed:', error);
			if (allowFullDocumentFallback) {
				this.options.reloadDocument(url.href);
			}
			return false;
		} finally {
			complete();
			this.pendingNavigations--;

			const navigationRuntime = getEcoNavigationRuntime();
			if (!navigationRuntime.hasPendingNavigationTransaction()) {
				queuedNavigationHref = this.queuedNavigationHref;
				this.queuedNavigationHref = null;
			}

			const ownerState = navigationRuntime.getOwnerState();
			const replay = decideQueuedNavigationReplay({
				queuedHref: queuedNavigationHref,
				committedHref: window.location.href,
				routeToCoordinator:
					ownerState.owner !== 'none' &&
					ownerState.owner !== 'browser-router' &&
					ownerState.canHandleSpaNavigation,
			});

			if (replay.kind === 'coordinator-navigate') {
				void navigationRuntime.requestNavigation({
					href: replay.href,
					direction: 'forward',
					source: 'browser-router',
				});
			} else if (replay.kind === 'local-navigate') {
				void this.performNavigation(new URL(replay.href, window.location.origin), 'forward');
			}
		}
	}
}

/**
 * Creates and starts a router instance.
 *
 * Returns the router already active in the document when there is one, so options passed
 * on later calls are ignored. Call `stop()` on the active router first to replace it with
 * one that has different options.
 *
 * @remarks
 * Re-running a Layout's Browser Script (for example via `data-eco-rerun` after a browser-router
 * page commit) therefore reuses the live router instead of registering a second set of
 * click listeners and coordinator registrations.
 *
 * @param options - Configuration options for the router
 * @returns The active EcoRouter instance, started
 */
export function createRouter(options?: EcoRouterOptions): EcoRouter {
	const existingRouter = getActiveRouter();
	if (existingRouter) {
		return existingRouter;
	}
	const router = new EcoRouter(options);
	setActiveRouter(router);
	router.start();
	return router;
}

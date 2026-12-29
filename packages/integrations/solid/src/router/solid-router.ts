import { isProductionRuntime } from '@ecopages/core';
import {
	answerUnheardTraversal,
	type ClientRouterOptions,
	commitHistoryEntry,
	commitNavigationPage,
	decideQueuedNavigationReplay,
	DEFAULT_CLIENT_ROUTER_OPTIONS,
	ECO_DOCUMENT_OWNER_ATTRIBUTE,
	type EcoFragmentClick,
	type EcoNavigationDirection,
	type EcoNavigationTransaction,
	type EcoPendingNavigationIntent,
	ensureRootViewTransitionStyles,
	fetchNavigationPage,
	getAnchorFromNavigationEvent,
	getEcoNavigationRuntime,
	getFragmentClick,
	getLinkNavigationDecision,
	invalidateNavigationHtml,
	isFragmentPopState,
	isSameBrowserBuild,
	isSamePageHref,
	isStaticAssetHref,
	isWithinBasePath,
	loadNavigationGlobalScripts,
	manageWindowScroll,
	recordServerHead,
	recoverPendingNavigationHref,
	releaseLiveOwner,
	restoreScrollPositions,
	saveScrollPositions,
	schedulePageLoad,
	syncDocumentElementAttributes,
} from '@ecopages/core/client';
import { providePageRouter } from '../browser/page-router.ts';
import { composeView } from '../compose-view.ts';
import { ROUTER_OWNER } from '../solid.constants.ts';
import { PageSwap } from './page-swap.ts';
import { type RouterNavigateRequestOptions, setActiveNavigate, setNavigating } from './router-state.ts';

type VisitOptions = {
	direction: EcoNavigationDirection;
	/** Asks the server also when the page is kept. A visit to the page that is shown always does. */
	fresh?: boolean;
	skipViewTransition?: boolean;
};

const SYNCED_DOCUMENT_ATTRIBUTES = ['lang', 'dir', ECO_DOCUMENT_OWNER_ATTRIBUTE];

const toPath = ({ pathname, search, hash }: URL): string => `${pathname}${search}${hash}`;

/** Has the browser load `href`, also when only a fragment tells it from the current URL. */
function loadDocument(href: string): void {
	if (window.location.href === href) window.location.reload();
	else window.location.assign(href);
}

/**
 * Follows links between Solid Pages without loading a document, and keeps the Layouts consecutive Pages share.
 *
 * @remarks
 * It runs from the first Solid Page of the document on. While another runtime owns the page, it leaves links and the
 * history to that one, and takes over again with the next Solid Page.
 */
export class SolidRouter {
	private readonly options: Required<ClientRouterOptions>;
	private readonly pages = new PageSwap();
	private readonly listeners = new AbortController();
	private unregister?: () => void;
	private visits = 0;
	/** The URL of the page that is shown, also when another router brought it in, or the last fragment of it that the visitor followed. */
	private shownHref = window.location.href;
	private pointerIntent: EcoPendingNavigationIntent | null = null;
	private queuedHref: string | null = null;
	private fragmentClick: EcoFragmentClick | null = null;

	constructor(options: ClientRouterOptions = {}) {
		this.options = { ...DEFAULT_CLIENT_ROUTER_OPTIONS, ...options };
	}

	start(): void {
		recordServerHead();
		if (this.options.viewTransitions) ensureRootViewTransitionStyles();
		const { signal } = this.listeners;
		document.addEventListener('pointerdown', (event) => this.onPointerDown(event), { capture: true, signal });
		document.addEventListener('click', (event) => this.onClick(event), { capture: true, signal });
		document.addEventListener('eco:after-swap', () => (this.shownHref = window.location.href), { signal });
		window.addEventListener('popstate', () => this.onPopState(), { signal });
		const runtime = getEcoNavigationRuntime();
		this.unregister = runtime.register({
			owner: ROUTER_OWNER,
			navigate: async ({ href, direction = 'forward', source }) => {
				await this.visit(href, { direction, skipViewTransition: source === 'browser-router' });
				return true;
			},
			handoffNavigation: async ({ href, finalHref = href, direction = 'forward', document: next }) => {
				await this.run(href, (transaction) =>
					this.commit(new URL(finalHref, window.location.href), next, transaction, { direction }),
				);
				return true;
			},
			reloadCurrentPage: async (request) => {
				if (this.visits > 0 || request?.documentChanged) return false;
				const { href } = window.location;
				if (request?.clearCache) invalidateNavigationHtml(href);
				await this.visit(href, { direction: 'replace', fresh: true, skipViewTransition: true });
				return true;
			},
			cleanupBeforeHandoff: () => {
				this.pointerIntent = null;
				this.queuedHref = null;
			},
		});
		runtime.claimOwnership(ROUTER_OWNER);
		setActiveNavigate((url, options) => this.navigate(url, options));
		providePageRouter({
			createPageView: (host, page, layouts) =>
				this.options.persistLayouts
					? this.pages.createPageView(host, page, layouts)
					: composeView(page, layouts),
		});
		schedulePageLoad(
			document,
			{ url: new URL(window.location.href), direction: 'replace' },
			{ isSuperseded: () => signal.aborted },
		);
		answerUnheardTraversal((shownHref) => {
			this.shownHref = shownHref;
			this.onPopState();
		});
	}

	stop(): void {
		this.listeners.abort();
		getEcoNavigationRuntime().cancelCurrentNavigationTransaction();
		this.unregister?.();
		setActiveNavigate(undefined);
	}

	/** Navigates to `url`, and has the browser load one the app has no page for. */
	navigate(url: string, { replace = false }: RouterNavigateRequestOptions = {}): Promise<void> {
		return this.visit(url, { direction: replace ? 'replace' : 'forward' });
	}

	private isActive(): boolean {
		return getEcoNavigationRuntime().getOwnerState().owner === ROUTER_OWNER;
	}

	private debug(message: string, ...details: unknown[]): void {
		if (this.options.debug) console.debug(`[ecopages] Solid router: ${message}`, ...details);
	}

	private onPointerDown(event: PointerEvent): void {
		this.pointerIntent = null;
		if (!this.isActive()) return;
		const link = getAnchorFromNavigationEvent(event, this.options.linkSelector);
		const decision = link && getLinkNavigationDecision(event, link, this.options);
		if (!decision?.shouldIntercept) return;
		this.pointerIntent = { href: decision.href, timestamp: performance.now() };
		if (this.visits > 0) this.queuedHref = decision.href;
	}

	/**
	 * Follows the link of a click.
	 *
	 * @remarks
	 * A swap between pressing and releasing the pointer takes the link away, and the click lands elsewhere. Then the
	 * link that was pressed counts.
	 */
	private onClick(event: MouseEvent): void {
		const intent = this.pointerIntent;
		this.pointerIntent = null;
		this.fragmentClick = null;
		if (!this.isActive()) return;
		const link = getAnchorFromNavigationEvent(event, this.options.linkSelector);
		const decision = link && getLinkNavigationDecision(event, link, this.options);
		if (link && decision && !decision.shouldIntercept) {
			this.fragmentClick = getFragmentClick(event, link, decision, performance.now());
			this.debug(`leaves ${link.href} to the browser: ${decision.reason}`);
			return;
		}
		const href = decision?.shouldIntercept
			? decision.href
			: recoverPendingNavigationHref(intent, this.visits > 0, performance.now());
		if (!href) return;
		event.preventDefault();
		this.queuedHref = null;
		void this.visit(href, { direction: 'forward' });
	}

	private onPopState(): void {
		const { fragmentClick } = this;
		this.fragmentClick = null;
		if (!this.isActive()) return;
		const { href } = window.location;
		if (
			!getEcoNavigationRuntime().hasPendingNavigationTransaction() &&
			isFragmentPopState(href, this.shownHref, fragmentClick, performance.now())
		) {
			this.shownHref = href;
			return;
		}
		void this.visit(href, { direction: 'back' });
	}

	/** Fetches and shows the page at `href`. The browser loads it instead when it is no page to swap in. */
	private async visit(href: string, options: VisitOptions): Promise<void> {
		const url = new URL(href, window.location.href);
		if (url.origin !== window.location.origin || !isWithinBasePath(url.pathname) || isStaticAssetHref(url.href)) {
			loadDocument(url.href);
			return;
		}
		await this.run(url.href, async (transaction) => {
			const page = await fetchNavigationPage(url, {
				signal: transaction.signal,
				bypassCache: options.fresh || isSamePageHref(url.href, this.shownHref),
				keepDynamicFor: isProductionRuntime() ? this.options.keepDynamicPages : 0,
			});
			if (!transaction.isCurrent()) return;
			if (!page) {
				loadDocument(url.href);
				return;
			}
			const runtime = getEcoNavigationRuntime();
			const owner = runtime.resolveDocumentOwner(page.document, 'browser-router');
			if (owner === ROUTER_OWNER) {
				await this.commit(page.finalUrl, page.document, transaction, options);
				return;
			}
			const handled = await runtime.requestHandoff({
				href: url.href,
				finalHref: page.finalUrl.href,
				direction: options.direction,
				document: page.document,
				html: page.html,
				source: ROUTER_OWNER,
				targetOwner: owner,
				isStaleSourceNavigation: () => !transaction.isCurrent(),
			});
			if (!handled) loadDocument(page.finalUrl.href);
		});
	}

	/** Runs one navigation, which replaces the one before. The browser loads `href` when it fails. */
	private async run(href: string, navigate: (transaction: EcoNavigationTransaction) => Promise<void>): Promise<void> {
		const transaction = getEcoNavigationRuntime().beginNavigationTransaction();
		this.visits++;
		setNavigating(true);
		this.debug(`navigates to ${href}`);
		try {
			await navigate(transaction);
		} catch (error) {
			if (transaction.isCurrent()) {
				console.error('[ecopages] Navigation failed:', error);
				loadDocument(href);
			}
		} finally {
			transaction.complete();
			this.visits--;
			if (this.visits === 0) {
				setNavigating(false);
				this.replayQueued();
			}
		}
	}

	/** Follows a link that was pressed during a navigation whose swap took the link away before the click. */
	private replayQueued(): void {
		const { queuedHref } = this;
		this.queuedHref = null;
		const replay = decideQueuedNavigationReplay({
			queuedHref,
			committedHref: this.shownHref,
			routeToCoordinator: false,
		});
		if (replay.kind !== 'none' && this.isActive()) void this.visit(replay.href, { direction: 'forward' });
	}

	private async commit(
		url: URL,
		document: Document,
		transaction: EcoNavigationTransaction,
		{ direction, skipViewTransition = false }: VisitOptions,
	): Promise<void> {
		const isStale = () => !transaction.isCurrent();
		if (!isSameBrowserBuild(document)) {
			loadDocument(url.href);
			return;
		}
		if (!(await loadNavigationGlobalScripts(document))) {
			throw new Error('A global script of the next page failed to load.');
		}
		if (isStale()) return;
		const next = await this.pages.load(document);
		if (!next) throw new Error('The next page has no Solid root.');
		if (isStale()) return;
		const isShared = await this.pages.prepareShared(next);
		if (isStale()) return;

		const previousUrl = new URL(this.shownHref);
		let swapped: Element | undefined;
		await commitNavigationPage({
			url,
			direction,
			newDocument: document,
			isStale,
			isSuperseded: () => transaction.isSuperseded(),
			viewTransitionsEnabled: this.options.viewTransitions && !skipViewTransition,
			includeBodyScripts: (script) => swapped?.contains(script) ?? false,
			onReloadRequested: () => {
				if (!isStale()) loadDocument(url.href);
			},
			beforeCommit: () => {
				saveScrollPositions(toPath(previousUrl));
				commitHistoryEntry(url, direction);
			},
			releaseOutgoingPage: () => releaseLiveOwner(ROUTER_OWNER),
			swap: () => {
				syncDocumentElementAttributes(window.document, document, SYNCED_DOCUMENT_ATTRIBUTES);
				swapped = (isShared && this.pages.replaceShared(next)) || this.pages.replaceAll(next);
			},
			onSwapped: () => getEcoNavigationRuntime().claimOwnership(ROUTER_OWNER),
			afterSwap: () => {
				const { scrollBehavior, smoothScroll } = this.options;
				manageWindowScroll(url, previousUrl, { scrollBehavior, smoothScroll });
				restoreScrollPositions(toPath(url), direction === 'back');
			},
		});
	}
}

let router: SolidRouter | undefined;

/** Starts the client router of the document, once. */
export function startSolidRouter(options?: ClientRouterOptions): void {
	if (router) return;
	router = new SolidRouter(options);
	router.start();
}

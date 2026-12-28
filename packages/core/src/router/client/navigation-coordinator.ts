/**
 * Shared browser-side navigation coordinator.
 *
 * This module is the client runtime contract used by browser-router,
 * react-router, and HMR code to coordinate ownership, cross-runtime handoff,
 * current-page reloads, and stale-navigation cancellation.
 *
 * The coordinator stays framework-agnostic: browser runtimes register their
 * capabilities here, and the coordinator arbitrates which runtime currently
 * owns the document and which navigation transaction is still current.
 *
 * @module
 */

import { ECO_PERSIST_ATTRIBUTE } from '../../client/navigation-attributes.ts';

export const ECO_NAVIGATION_COORDINATOR_ID = 'eco-navigation-coordinator';

/** Logical owner name for a browser navigation runtime. */
export type EcoNavigationOwner = 'none' | 'browser-router' | 'react-router' | (string & {});

/** HTML attribute used to persist the rendered document owner across navigations. */
export const ECO_DOCUMENT_OWNER_ATTRIBUTE = 'data-eco-document-owner';

/** High-level navigation direction understood by browser runtimes. */
export type EcoNavigationDirection = 'forward' | 'back' | 'replace';

/** Navigation request sent between browser runtimes. */
export type EcoNavigationRequest = {
	href: string;
	direction?: EcoNavigationDirection;
	source?: EcoNavigationOwner;
};

/** Navigation handoff request that includes a pre-fetched document. */
export type EcoNavigationHandoffRequest = EcoNavigationRequest & {
	finalHref?: string;
	targetOwner: EcoNavigationOwner;
	document: Document;
	html?: string;
	/**
	 * Reports whether the source runtime's original navigation has already been
	 * superseded.
	 *
	 * Target runtimes use this to ignore handoff work that arrives after a newer
	 * navigation has already claimed ownership.
	 */
	isStaleSourceNavigation?: () => boolean;
};

/** Request to reload the current page through the active runtime. */
export type EcoReloadRequest = {
	/**
	 * Clears runtime-owned caches before reloading.
	 *
	 * Runtimes use this when a reload must discard persisted client state such as
	 * cached layouts or route-local module instances.
	 */
	clearCache?: boolean;
	/**
	 * Whether the document around the page changed too, as after an edit to the Html template in development. A runtime
	 * that renders only the page returns `false`, and the document loads again.
	 */
	documentChanged?: boolean;
	source?: EcoNavigationOwner;
};

/** Snapshot of the coordinator's current runtime ownership state. */
export type EcoNavigationOwnerState = {
	owner: EcoNavigationOwner;
	canHandleSpaNavigation: boolean;
	/** The attribute that keeps an element across the owner's head and body updates; see the registration's. */
	persistAttribute: string;
};

/**
 * Coordinator-managed navigation transaction.
 *
 * Runtimes use this to determine whether async work has become stale and to
 * cancel or complete the active navigation sequence.
 */
export type EcoNavigationTransaction = {
	id: number;
	signal: AbortSignal;
	isCurrent: () => boolean;
	/**
	 * Whether a newer navigation began or this one was cancelled.
	 *
	 * @remarks
	 * Unlike `!isCurrent()`, this stays false after `complete()`, so work scheduled for a committed
	 * navigation (such as `eco:page-load`) is skipped only when another navigation replaced it.
	 */
	isSuperseded: () => boolean;
	cancel: () => void;
	complete: () => void;
};

export type EcoNavigationRuntimeRegistration = {
	owner: EcoNavigationOwner;
	navigate?: (request: EcoNavigationRequest) => Promise<boolean | void>;
	handoffNavigation?: (request: EcoNavigationHandoffRequest) => Promise<boolean | void>;
	/**
	 * Reloads the current page through the runtime's local navigation mechanism.
	 *
	 * Implementations may honor `request.clearCache` to discard persisted runtime state before reloading.
	 */
	reloadCurrentPage?: (request?: EcoReloadRequest) => Promise<boolean | void>;
	/**
	 * Releases runtime-owned client state before another runtime commits a new
	 * document.
	 *
	 * This hook intentionally does not run as part of `requestHandoff()`. The
	 * accepting runtime decides when cleanup is safe so cross-runtime handoffs do
	 * not blank the current page before the incoming document is ready.
	 * The document is replaced as soon as it returns.
	 */
	cleanupBeforeHandoff?: () => void;
	/**
	 * Starts keeping what the runtime needs to preserve page state on `reloadCurrentPage`.
	 *
	 * @remarks
	 * Development HMR turns this on through `enableReloadStatePreservation()`. A runtime that registers later
	 * is told on registration, so production navigation never pays for it.
	 */
	enableReloadStatePreservation?: () => void;
	/**
	 * The attribute that keeps an element across the runtime's head and body updates, when it is not
	 * `data-eco-persist`.
	 *
	 * @remarks
	 * A head update another runtime applies on the owner's page, such as the refetch after a hot update, keeps the
	 * elements the owner persists.
	 */
	persistAttribute?: string;
};

/** Public browser-side navigation coordinator interface. */
export interface EcoNavigationRuntime {
	/** Returns the currently active runtime owner and whether it can handle SPA navigation. */
	getOwnerState(): EcoNavigationOwnerState;
	/** Starts a new navigation transaction, invalidating the previously active one. */
	beginNavigationTransaction(): EcoNavigationTransaction;
	/** Reports whether a navigation transaction is still in flight. */
	hasPendingNavigationTransaction(): boolean;
	/** Cancels the active navigation transaction, if one exists. */
	cancelCurrentNavigationTransaction(): void;
	/** Claims ownership for a runtime that is ready to drive SPA navigation. */
	claimOwnership(owner: EcoNavigationOwner): void;
	/** Releases ownership when the given runtime no longer controls the document. */
	releaseOwnership(owner: EcoNavigationOwner): void;
	/** Resolves document ownership from the rendered owner marker or fallback. */
	resolveDocumentOwner(doc: Document, fallbackOwner?: EcoNavigationOwner): EcoNavigationOwner;
	/** Reads and adopts the rendered document owner as the active runtime owner. */
	adoptDocumentOwner(doc: Document, fallbackOwner?: EcoNavigationOwner): EcoNavigationOwner;
	/** Registers a runtime implementation with the coordinator. */
	register(runtime: EcoNavigationRuntimeRegistration): () => void;
	/** Requests navigation through another eligible registered runtime. */
	requestNavigation(request: EcoNavigationRequest): Promise<boolean>;
	/**
	 * Hands a pre-fetched document to the target runtime, or to `browser-router`, which takes any document, when the
	 * target takes none.
	 *
	 * The coordinator delegates the document but does not clean up the current
	 * owner first. Cleanup timing belongs to the accepting runtime so a stale or
	 * superseded handoff cannot tear down the current page prematurely.
	 */
	requestHandoff(request: EcoNavigationHandoffRequest): Promise<boolean>;
	/** Requests the active runtime to reload the current page. */
	reloadCurrentPage(request?: EcoReloadRequest): Promise<boolean>;
	/**
	 * Runs a target runtime's cleanup hook before handoff, and ends its ownership.
	 *
	 * @remarks
	 * The ownership ends even when the hook throws, and the error reaches the caller.
	 */
	cleanupOwner(owner: EcoNavigationOwner): void;
	/** Asks every registered runtime, and each one that registers later, to preserve state on reloads. */
	enableReloadStatePreservation(): void;
}

/**
 * Reads the explicit browser document owner marker from a rendered HTML document.
 *
 * Documents without a marker return `null`, allowing runtimes to fall back to
 * their local default behavior without scanning hydration scripts.
 */
export function getEcoDocumentOwner(doc: Document): EcoNavigationOwner | null {
	const owner = doc.documentElement.getAttribute(ECO_DOCUMENT_OWNER_ATTRIBUTE);
	return owner && owner.length > 0 ? (owner as EcoNavigationOwner) : null;
}

function getCandidateOwners(
	currentOwner: EcoNavigationOwner,
	registrations: Map<EcoNavigationOwner, EcoNavigationRuntimeRegistration>,
	excludedOwner?: EcoNavigationOwner,
): EcoNavigationOwner[] {
	const owners: EcoNavigationOwner[] = [];

	if (currentOwner !== 'none' && currentOwner !== excludedOwner) {
		owners.push(currentOwner);
	}

	for (const owner of registrations.keys()) {
		if (owner === currentOwner || owner === excludedOwner) {
			continue;
		}

		owners.push(owner);
	}

	return owners;
}

/** @internal */
export function createEcoNavigationRuntime(): EcoNavigationRuntime {
	const registrations = new Map<EcoNavigationOwner, EcoNavigationRuntimeRegistration>();
	let owner: EcoNavigationOwner = 'none';
	let reloadStatePreservationEnabled = false;
	let navigationSequence = 0;
	let navigationAbortController: AbortController | null = null;

	const cancelNavigationTransaction = (navigationId: number, abortController: AbortController): void => {
		if (navigationSequence !== navigationId || navigationAbortController !== abortController) {
			return;
		}

		navigationSequence += 1;
		navigationAbortController = null;
		abortNavigation(abortController);
	};

	const completeNavigationTransaction = (navigationId: number, abortController: AbortController): void => {
		if (navigationSequence !== navigationId || navigationAbortController !== abortController) {
			return;
		}

		navigationAbortController = null;
	};

	const runtime: EcoNavigationRuntime = {
		getOwnerState(): EcoNavigationOwnerState {
			const activeRuntime = registrations.get(owner);
			return {
				owner,
				canHandleSpaNavigation: typeof activeRuntime?.navigate === 'function',
				persistAttribute: activeRuntime?.persistAttribute ?? ECO_PERSIST_ATTRIBUTE,
			};
		},

		hasPendingNavigationTransaction(): boolean {
			return navigationAbortController !== null;
		},

		beginNavigationTransaction(): EcoNavigationTransaction {
			if (navigationAbortController) abortNavigation(navigationAbortController);
			const abortController = new AbortController();
			const navigationId = ++navigationSequence;
			navigationAbortController = abortController;

			return {
				id: navigationId,
				signal: abortController.signal,
				isCurrent: () => navigationSequence === navigationId && navigationAbortController === abortController,
				isSuperseded: () => navigationSequence !== navigationId,
				cancel: () => {
					cancelNavigationTransaction(navigationId, abortController);
				},
				complete: () => {
					completeNavigationTransaction(navigationId, abortController);
				},
			};
		},

		cancelCurrentNavigationTransaction(): void {
			if (!navigationAbortController) {
				return;
			}

			cancelNavigationTransaction(navigationSequence, navigationAbortController);
		},

		claimOwnership(nextOwner: EcoNavigationOwner): void {
			owner = nextOwner;
		},

		releaseOwnership(currentOwner: EcoNavigationOwner): void {
			if (owner !== currentOwner) {
				return;
			}

			owner = 'none';
		},

		resolveDocumentOwner(doc: Document, fallbackOwner: EcoNavigationOwner = 'none'): EcoNavigationOwner {
			return getEcoDocumentOwner(doc) ?? fallbackOwner;
		},

		adoptDocumentOwner(doc: Document, fallbackOwner: EcoNavigationOwner = 'none'): EcoNavigationOwner {
			const nextOwner = runtime.resolveDocumentOwner(doc, fallbackOwner);
			owner = nextOwner;
			return nextOwner;
		},

		register(registration: EcoNavigationRuntimeRegistration): () => void {
			registrations.set(registration.owner, registration);
			if (reloadStatePreservationEnabled) {
				registration.enableReloadStatePreservation?.();
			}

			return () => {
				const currentRegistration = registrations.get(registration.owner);
				if (currentRegistration !== registration) {
					return;
				}

				registrations.delete(registration.owner);
				if (owner === registration.owner) {
					owner = 'none';
				}
			};
		},

		async requestNavigation(request: EcoNavigationRequest): Promise<boolean> {
			for (const candidateOwner of getCandidateOwners(owner, registrations, request.source)) {
				const registration = registrations.get(candidateOwner);
				if (!registration?.navigate) {
					continue;
				}

				const handled = await registration.navigate(request);
				if (handled !== false) {
					return true;
				}
			}

			return false;
		},

		async requestHandoff(request: EcoNavigationHandoffRequest): Promise<boolean> {
			if (request.targetOwner === 'none') {
				return false;
			}

			if (request.isStaleSourceNavigation?.()) {
				return true;
			}

			const handoffNavigation = [request.targetOwner, 'browser-router']
				.filter((candidate) => candidate !== request.source)
				.map((candidate) => registrations.get(candidate)?.handoffNavigation)
				.find((candidate) => candidate !== undefined);
			if (!handoffNavigation) {
				return false;
			}

			const handled = await handoffNavigation(request);
			return handled !== false;
		},

		async reloadCurrentPage(request?: EcoReloadRequest): Promise<boolean> {
			for (const candidateOwner of getCandidateOwners(owner, registrations)) {
				const registration = registrations.get(candidateOwner);
				if (!registration?.reloadCurrentPage) {
					continue;
				}

				const handled = await registration.reloadCurrentPage(request);
				return handled !== false;
			}

			return false;
		},

		enableReloadStatePreservation(): void {
			if (reloadStatePreservationEnabled) {
				return;
			}

			reloadStatePreservationEnabled = true;
			for (const registration of registrations.values()) {
				registration.enableReloadStatePreservation?.();
			}
		},

		cleanupOwner(targetOwner: EcoNavigationOwner): void {
			if (targetOwner === 'none') {
				return;
			}

			try {
				registrations.get(targetOwner)?.cleanupBeforeHandoff?.();
			} finally {
				if (owner === targetOwner) owner = 'none';
			}
		},
	};

	return runtime;
}

function abortNavigation(controller: AbortController): void {
	controller.abort(new DOMException(`Navigation cancelled by ${ECO_NAVIGATION_COORDINATOR_ID}`, 'AbortError'));
}

let navigationRuntime: EcoNavigationRuntime | undefined;

function cancelPendingNavigation(): void {
	navigationRuntime?.cancelCurrentNavigationTransaction();
}

function cancelRestoredNavigation(event: PageTransitionEvent): void {
	if (event.persisted) cancelPendingNavigation();
}

/** Returns the document's shared coordinator for navigation ownership, handoff, and reloads. */
export function getEcoNavigationRuntime(): EcoNavigationRuntime {
	if (!navigationRuntime) {
		navigationRuntime = createEcoNavigationRuntime();
		if (typeof globalThis.window?.addEventListener === 'function') {
			window.addEventListener('pageshow', cancelRestoredNavigation);
			window.addEventListener('pagehide', cancelPendingNavigation);
		}
	}
	return navigationRuntime;
}

/**
 * @internal
 * @remarks Browser tests share the loaded ES module between cases and need a fresh coordinator.
 * The document listeners refer to the current singleton and are deduplicated by callback identity.
 */
export function resetEcoNavigationRuntime(): void {
	cancelPendingNavigation();
	navigationRuntime = undefined;
}

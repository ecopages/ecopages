import { isProductionRuntime } from '@ecopages/core';
import { setPageState } from '../hydration/browser/page-runtime.ts';
import {
	decideQueuedNavigationReplay,
	type EcoNavigationTransaction,
	getEcoNavigationRuntime,
	setActivePageModule,
} from '@ecopages/core/client';
import type { Dispatch, MutableRefObject, SetStateAction, TransitionStartFunction } from 'react';
import type { PageState } from './navigation.ts';
import {
	applyHandoffNavigation,
	applySpaNavigation,
	resolveReactNavigation,
	type ReactNavigationOutcome,
} from './navigation-orchestrator.ts';
import { restoreScrollPositions, saveScrollPositions } from '@ecopages/core/client';
import type { ClientRouterOptions } from '@ecopages/core/client';

export type RouterNavigateOptions = {
	isPopState?: boolean;
	pushHistory?: boolean;
	skipViewTransition?: boolean;
	/** Asks the server also when the page is kept. A navigation to the page that is shown always does. */
	fresh?: boolean;
};

type PendingRender = {
	navigationId: number;
	page: PageState;
	resolve: () => void;
};

export type RouterNavigateRunnerDeps = {
	options: ClientRouterOptions;
	pendingRenderRef: MutableRefObject<PendingRender | null>;
	activeNavigationRef: MutableRefObject<EcoNavigationTransaction | null>;
	isNavigatingRef: MutableRefObject<boolean>;
	runtimeActiveRef: MutableRefObject<boolean>;
	queuedNavigationHrefRef: MutableRefObject<string | null>;
	committedPathRef: MutableRefObject<string>;
	setIsNavigating: Dispatch<SetStateAction<boolean>>;
	setCurrentPage: Dispatch<SetStateAction<PageState>>;
	startTransition: TransitionStartFunction;
	replayLocalNavigate: (href: string) => void;
	createDeferred: <T>() => { promise: Promise<T>; resolve: (value: T) => void };
};

function createWaitForRender(
	pendingRenderRef: MutableRefObject<PendingRender | null>,
	navigationId: number,
	createDeferred: RouterNavigateRunnerDeps['createDeferred'],
) {
	return (nextPage: PageState) => {
		pendingRenderRef.current?.resolve();
		const renderDeferred = createDeferred<void>();
		pendingRenderRef.current = {
			navigationId,
			page: nextPage,
			resolve: renderDeferred.resolve,
		};
		return renderDeferred.promise;
	};
}

async function applyRouterNavigationOutcome(
	outcome: ReactNavigationOutcome,
	input: {
		isStale: () => boolean;
		isSuperseded: () => boolean;
		skipViewTransition: boolean;
		isPopState: boolean;
		navigationId: number;
		navigationRuntime: ReturnType<typeof getEcoNavigationRuntime>;
		deps: RouterNavigateRunnerDeps;
	},
): Promise<void> {
	if (outcome.kind === 'stale') {
		return;
	}

	if (outcome.kind === 'hard-navigation') {
		if (outcome.mode === 'assign') {
			window.location.assign(outcome.href);
		} else {
			window.location.href = outcome.href;
		}
		return;
	}

	if (outcome.kind === 'spa') {
		const waitForRender = createWaitForRender(
			input.deps.pendingRenderRef,
			input.navigationId,
			input.deps.createDeferred,
		);
		await applySpaNavigation(
			outcome,
			{
				isStale: input.isStale,
				isSuperseded: input.isSuperseded,
				hardAssign: (href) => {
					window.location.assign(href);
				},
				viewTransitionsEnabled: Boolean(input.deps.options.viewTransitions),
				saveScrollPositions: () => saveScrollPositions(input.deps.committedPathRef.current),
				restoreScrollPositions,
				updateHistory: (finalPath, requestedUrl, direction) => {
					if (direction === 'forward') {
						window.history.pushState(null, '', finalPath);
					} else if (direction === 'replace' || finalPath !== requestedUrl) {
						window.history.replaceState(null, '', finalPath);
					}
				},
				commitPageData: (moduleUrl, props, document, tierProps) => {
					setActivePageModule(moduleUrl);
					setPageState({
						module: moduleUrl,
						props,
						...(tierProps && { tiers: tierProps }),
						document,
					});
				},
				setCurrentPage: input.deps.setCurrentPage,
				waitForRender,
				runInReactTransition: (update) => {
					input.deps.startTransition(update);
				},
				onCommittedPath: (finalPath) => {
					input.deps.committedPathRef.current = finalPath;
				},
			},
			{ skipViewTransition: input.skipViewTransition, isPopState: input.isPopState },
		);
		return;
	}

	await applyHandoffNavigation(outcome, {
		isStale: input.isStale,
		requestHandoff: (request) =>
			input.navigationRuntime.requestHandoff({
				...request,
				source: 'react-router',
				targetOwner: input.navigationRuntime.resolveDocumentOwner(request.document, 'browser-router'),
			}),
		hardAssign: (href) => {
			window.location.assign(href);
		},
	});
}

function finalizeRouterNavigate(input: {
	isStale: () => boolean;
	navigationId: number;
	navigation: EcoNavigationTransaction;
	navigationRuntime: ReturnType<typeof getEcoNavigationRuntime>;
	deps: RouterNavigateRunnerDeps;
}): void {
	const { deps, isStale, navigation, navigationId, navigationRuntime } = input;

	if (!isStale()) {
		deps.isNavigatingRef.current = false;
		deps.setIsNavigating(false);
	}

	const shouldReplayQueuedNavigation = deps.activeNavigationRef.current?.id === navigationId;
	const queuedNavigationHref = shouldReplayQueuedNavigation ? deps.queuedNavigationHrefRef.current : null;
	const replay = decideQueuedNavigationReplay({
		queuedHref: queuedNavigationHref,
		committedHref: deps.committedPathRef.current,
		routeToCoordinator: !deps.runtimeActiveRef.current,
	});

	navigation.complete();
	if (deps.activeNavigationRef.current?.id === navigationId) {
		deps.activeNavigationRef.current = null;
	}

	if (replay.kind === 'none') {
		return;
	}

	deps.queuedNavigationHrefRef.current = null;

	if (replay.kind === 'local-navigate') {
		deps.replayLocalNavigate(replay.href);
		return;
	}

	void navigationRuntime
		.requestNavigation({
			href: replay.href,
			direction: 'forward',
			source: 'react-router',
		})
		.then((handled) => {
			if (!handled) {
				window.location.assign(replay.href);
			}
		});
}

/** Whether `url` is the page that is shown, whatever its fragment. */
function isShownPage(url: string, shownPath: string): boolean {
	const [target, shown] = [url, shownPath].map((href) => {
		const page = new URL(href, window.location.href);
		page.hash = '';
		return page.href;
	});
	return target === shown;
}

export async function runRouterNavigate(
	url: string,
	navigationOptions: RouterNavigateOptions,
	deps: RouterNavigateRunnerDeps,
): Promise<void> {
	const { isPopState = false, pushHistory = false, skipViewTransition = false, fresh = false } = navigationOptions;
	const navigationRuntime = getEcoNavigationRuntime();
	const navigation = navigationRuntime.beginNavigationTransaction();
	deps.activeNavigationRef.current = navigation;
	const navigationId = navigation.id;
	const isStale = () => !navigation.isCurrent();
	const isSuperseded = () => navigation.isSuperseded();

	try {
		deps.isNavigatingRef.current = true;
		deps.setIsNavigating(true);

		const outcome = await resolveReactNavigation({
			url,
			signal: navigation.signal,
			isStale,
			isPopState,
			pushHistory,
			fresh: fresh || isShownPage(url, deps.committedPathRef.current),
			keepDynamicFor: isProductionRuntime() ? deps.options.keepDynamicPages : 0,
		});

		await applyRouterNavigationOutcome(outcome, {
			isStale,
			isSuperseded,
			skipViewTransition,
			isPopState,
			navigationId,
			navigationRuntime,
			deps,
		});
	} finally {
		finalizeRouterNavigate({
			isStale,
			navigationId,
			navigation,
			navigationRuntime,
			deps,
		});
	}
}

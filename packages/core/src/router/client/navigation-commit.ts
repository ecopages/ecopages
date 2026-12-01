import type { EcoNavigationDirection } from './navigation-coordinator.ts';
import { isSameVendorGraph } from './vendor-graph-version.ts';
import { completeNavigationLifecycle, dispatchBeforeSwap } from './navigation-lifecycle.ts';
import {
	activatePreparedNavigationScripts,
	prepareNavigationHead,
	type NavigationHeadUpdate,
} from './navigation-head.ts';
import { runNavigationViewTransition } from './navigation-view-transition.ts';
import { ECO_PERSIST_ATTRIBUTE } from '../../client/navigation-attributes.ts';

export type NavigationCommitPipelineResult = 'committed' | 'stale' | 'reload-requested';

export type NavigationCommitPipelineInput = {
	url: URL;
	direction: EcoNavigationDirection;
	newDocument: Document;
	isStale: () => boolean;
	/** Defaults to `isStale`; pass a predicate that stays false after completion to keep `eco:page-load` after `complete()`. */
	isSuperseded?: () => boolean;
	viewTransitionsEnabled: boolean;
	persistAttribute?: string;
	includeBodyScripts?: boolean;
	skipScriptActivation?: (script: HTMLScriptElement) => boolean;
	onReloadRequested?: () => void | Promise<void>;
	beforeTransition?: () => void | Promise<void>;
	beforeCommit?: () => void;
	swap: (headUpdate: NavigationHeadUpdate) => void | boolean | Promise<void | boolean>;
	onSwapped?: () => void | Promise<void>;
	afterSwap?: () => void | Promise<void>;
	afterLifecycle?: () => void | Promise<void>;
};

async function requestReload(input: NavigationCommitPipelineInput): Promise<NavigationCommitPipelineResult> {
	await input.onReloadRequested?.();
	return input.isStale() ? 'stale' : 'reload-requested';
}

function resolveIsSuperseded(input: NavigationCommitPipelineInput): () => boolean {
	return input.isSuperseded ?? input.isStale;
}

/**
 * Whether the page must get a full navigation instead of a swap.
 *
 * @remarks
 * A page rendered at another vendor graph version than the current one gets one before `eco:before-swap` is
 * dispatched or anything of it runs; see {@link isSameVendorGraph}. Otherwise a before-swap listener decides.
 */
function requiresFullNavigation(input: NavigationCommitPipelineInput): boolean {
	if (!isSameVendorGraph(input.newDocument)) return true;
	return dispatchBeforeSwap(document, {
		url: input.url,
		direction: input.direction,
		newDocument: input.newDocument,
	}).requestedReload;
}

/** Runs shared document work around the router-specific page swap. */
export async function commitNavigationPage(
	input: NavigationCommitPipelineInput,
): Promise<NavigationCommitPipelineResult> {
	let headUpdate: NavigationHeadUpdate | null = null;
	try {
		const requestedReload = requiresFullNavigation(input);
		if (input.isStale()) return 'stale';
		if (requestedReload) {
			return await requestReload(input);
		}

		const preparedHeadUpdate = await prepareNavigationHead(
			input.newDocument,
			input.persistAttribute ?? ECO_PERSIST_ATTRIBUTE,
			input.skipScriptActivation,
		);
		headUpdate = preparedHeadUpdate;
		if (input.isStale()) return 'stale';
		if (preparedHeadUpdate.requiresReload) {
			return await requestReload(input);
		}
		await input.beforeTransition?.();
		if (input.isStale()) return 'stale';

		let committed = false;
		let reloadRequested = false;
		await runNavigationViewTransition(
			async () => {
				if (input.isStale()) return false;
				if (preparedHeadUpdate.requiresReload) {
					reloadRequested = true;
					await requestReload(input);
					return false;
				}
				input.beforeCommit?.();
				if (input.isStale()) return false;
				preparedHeadUpdate.commit();
				const swapped = await input.swap(preparedHeadUpdate);
				if (swapped === false || input.isStale()) return false;
				await input.onSwapped?.();
				if (input.isStale()) return false;
				activatePreparedNavigationScripts(
					preparedHeadUpdate,
					input.persistAttribute ?? ECO_PERSIST_ATTRIBUTE,
					input.includeBodyScripts ?? true,
				);
				await input.afterSwap?.();
				if (input.isStale()) return false;
				committed = true;
				return true;
			},
			{ enabled: input.viewTransitionsEnabled, incomingDocument: input.newDocument },
		);
		if (reloadRequested) return input.isStale() ? 'stale' : 'reload-requested';
		if (input.isStale() || !committed) return 'stale';

		completeNavigationLifecycle(
			document,
			{ url: input.url, direction: input.direction },
			{ isSuperseded: resolveIsSuperseded(input) },
		);
		await input.afterLifecycle?.();
		return input.isStale() ? 'stale' : 'committed';
	} finally {
		headUpdate?.cancel();
	}
}

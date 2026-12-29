import type { EcoNavigationDirection } from './navigation-coordinator.ts';
import { isSameBrowserBuild } from './browser-build.ts';
import { completeNavigationLifecycle, dispatchBeforeSwap } from './navigation-lifecycle.ts';
import {
	activatePreparedNavigationScripts,
	prepareNavigationHead,
	type NavigationHeadUpdate,
} from './navigation-head.ts';
import { runNavigationViewTransition } from './navigation-view-transition.ts';
import { deferAutomaticIslandMounts } from '../../client/island-lifecycle.ts';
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
	/** Which scripts of the new body run, all of them by default. */
	includeBodyScripts?: boolean | ((script: HTMLScriptElement) => boolean);
	skipScriptActivation?: (script: HTMLScriptElement) => boolean;
	onReloadRequested?: () => void | Promise<void>;
	/** Updates the history, inside the transition, once nothing can turn the swap into a reload. */
	beforeCommit?: () => void;
	/**
	 * Releases what the outgoing page holds, inside the transition and directly before the head and body are replaced.
	 *
	 * @remarks
	 * The browser has captured the outgoing page by then, and the navigation is past its last stale and reload checks,
	 * so a page that is released is always replaced, and nothing runs between the release and the swap. What the release
	 * itself does to the head, such as an effect cleanup that removes a stylesheet, does not stop the commit.
	 */
	releaseOutgoingPage?: () => void;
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
 * A page rendered at another browser build than the current one gets one before `eco:before-swap` is
 * dispatched or anything of it runs; see {@link isSameBrowserBuild}. Otherwise a before-swap listener decides.
 */
function requiresFullNavigation(input: NavigationCommitPipelineInput): boolean {
	if (!isSameBrowserBuild(input.newDocument)) return true;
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
				const resumeIslands = deferAutomaticIslandMounts();
				let scripts: Promise<void> | undefined;
				try {
					input.releaseOutgoingPage?.();
					preparedHeadUpdate.commit();
					const swapped = await input.swap(preparedHeadUpdate);
					if (swapped === false || input.isStale()) return false;
					await input.onSwapped?.();
					if (input.isStale()) return false;
					scripts = activatePreparedNavigationScripts(
						preparedHeadUpdate,
						input.persistAttribute ?? ECO_PERSIST_ATTRIBUTE,
						input.includeBodyScripts ?? true,
					);
				} finally {
					if (scripts) void scripts.then(resumeIslands, resumeIslands);
					else resumeIslands();
				}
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

export { applyPartial, PartialResponseError, type ApplyPartialOptions } from './client/apply-partial.ts';
export type { PartialAssets, PartialData } from './types/partial.ts';
export { mountIslands, unmountIslands } from './client/island-lifecycle.ts';
export { setActivePageModule } from './client/active-page-module.ts';
export { getBasePath, getBaseUrl, isWithinBasePath, toAbsoluteUrl, withBasePath } from './utils/base-path.ts';
export { toPagePath } from './utils/page-format.ts';
export { DEV_PAGE_REFETCH_HEADER } from './adapters/shared/http/dev-html.ts';
export { FINISHED_HTML_HEADER } from './route-renderer/orchestration/streaming/finished-html-header.ts';
export { manageWindowScroll, type ManageWindowScrollOptions, type WindowScrollBehavior } from './client/scroll.ts';
export {
	applyViewTransitionNames,
	clearViewTransitionNames,
	ensureRootViewTransitionStyles,
	navigationHasNamedViewTransitions,
} from './client/view-transitions.ts';
export { ensurePageConfigLayouts } from './eco/page-layout-normalization.ts';
export { isSameBrowserBuild } from './router/client/browser-build.ts';
export { DEFAULT_CLIENT_ROUTER_OPTIONS, type ClientRouterOptions } from './router/client/client-router-options.ts';
export {
	isNonExecutableHeadScript,
	isRerunScript,
	shouldPersistExecutableInlineHeadScript,
} from './client/navigation-scripts/classification.ts';
export {
	getNavigationScriptIdentity,
	type NavigationScriptIdentity,
	type NavigationScriptIdentitySource,
} from './client/navigation-scripts/identity.ts';
export {
	getRegisteredRerunScript,
	registerRerunScript,
	RERUN_SRC_ATTR,
	type RerunScriptCallback,
} from './client/navigation-scripts/registry.ts';
export {
	collectRerunScripts,
	type PendingRerunScript,
	toRerunScriptActivation,
} from './client/navigation-scripts/rerun-queue.ts';
export {
	type EcoPendingNavigationIntent,
	getAnchorFromNavigationEvent,
	isStaticAssetHref,
	recoverPendingNavigationHref,
} from './router/client/link-intent.ts';
export {
	type FormNavigationDecision,
	type EcoFragmentClick,
	getFormNavigationDecision,
	getFragmentClick,
	getLinkNavigationDecision,
	getNavigableHrefFromClick,
	getNavigableHrefFromSubmit,
	isFragmentPopState,
	isSamePageHashNavigationHref,
	isSamePageHref,
	shouldPrefetchLink,
} from './router/client/link-navigation-policy.ts';
export {
	ECO_DOCUMENT_OWNER_ATTRIBUTE,
	type EcoNavigationDirection,
	type EcoNavigationOwner,
	type EcoNavigationRequest,
	type EcoNavigationRuntime,
	type EcoNavigationTransaction,
	type EcoReloadRequest,
	getEcoDocumentOwner,
	getEcoNavigationRuntime,
} from './router/client/navigation-coordinator.ts';
export { attachDeclarativeShadowRoots } from './router/client/declarative-shadow-dom.ts';
export { syncDocumentElementAttributes } from './router/client/document-element-sync.ts';
export { releaseLiveOwner } from './router/client/live-owner.ts';
export { answerUnheardTraversal, commitHistoryEntry } from './router/client/page-history.ts';
export { restoreScrollPositions, saveScrollPositions } from './router/client/scroll-persist.ts';
export {
	ECO_NAVIGATION_LIFECYCLE_EVENTS,
	schedulePageLoad,
	type EcoBeforeSwapEvent,
	type EcoNavigationEvent,
} from './router/client/navigation-lifecycle.ts';
export {
	activatePreparedNavigationScripts,
	activateScriptsInOrder,
	cacheNavigationHtml,
	clearNavigationHtmlCache,
	commitNavigationPage,
	decideQueuedNavigationReplay,
	ECO_PERSIST_ATTRIBUTE,
	fetchNavigationPage,
	getCachedNavigationHtml,
	invalidateNavigationHtml,
	loadNavigationGlobalScripts,
	type NavigationHeadUpdate,
	parseNavigationDocument,
	prepareNavigationHead,
	recordServerHead,
	type ScriptActivation,
} from './router/client/navigation-pipeline.ts';

export { setActivePageModule } from './client/active-page-module.ts';
/** @internal Lets Integration packages and core drop development-only work from a production build. */
export { IS_PRODUCTION_BUILD } from './browser-env.ts';
export { getBasePath, getBaseUrl, isWithinBasePath, toAbsoluteUrl, withBasePath } from './utils/base-path.ts';
export { toPagePath } from './utils/page-format.ts';
/** @internal Lets the browser code of an Integration refuse what JSON would not keep. */
export { findLostInJson } from './utils/lost-in-json.ts';
export { DEV_PAGE_REFETCH_HEADER } from './adapters/shared/http/dev-html.ts';
export { FINISHED_HTML_HEADER } from './route-renderer/orchestration/streaming/finished-html-header.ts';
/** @internal Lets Integration packages and the Dev Toolbar put the CSP nonce of the document on tags they add. */
export { adoptDocumentNonce, applyDocumentNonce } from './client/document-nonce.ts';
/** @internal Replays the clicks made on an Island Host before it hydrated. */
export {
	hasEarlyEvents,
	recordEarlyEvents,
	type RecordedEvent,
	replayEarlyEvents,
	takeEarlyEvents,
} from './client/early-events.ts';
/** @internal Starts the Islands of an Integration that have a trigger. */
export { type LateIslandsOptions, startLateIslands } from './client/late-islands.ts';
export { manageWindowScroll, type ManageWindowScrollOptions, type WindowScrollBehavior } from './client/scroll.ts';
export {
	applyViewTransitionNames,
	clearViewTransitionNames,
	ensureRootViewTransitionStyles,
	navigationHasNamedViewTransitions,
} from './client/view-transitions.ts';
export { ensurePageConfigLayouts } from './eco/page-layout-normalization.ts';
export { isSameBrowserBuild } from './router/client/browser-build.ts';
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
export {
	ECO_NAVIGATION_LIFECYCLE_EVENTS,
	schedulePageLoad,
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

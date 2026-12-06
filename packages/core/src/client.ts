export { type HmrHandler, registerHmrHandler } from './hmr/client/hmr-handler-registry.ts';
export {
	isHmrConnected,
	readHydrationDuration,
	reportHydrationDuration,
	setActivePageModule,
} from './hmr/client/hmr-session.ts';
/** @internal Lets Integration packages and core drop development-only work from a production build. */
export { IS_PRODUCTION_BUILD } from './browser-env.ts';
export { reportBuildError } from './hmr/client/build-error-presentation.ts';
export {
	type BuildErrorListener,
	type BuildErrorSnapshot,
	subscribeToBuildErrors,
} from './hmr/client/build-error-registry.ts';
/** @internal Lets Integration packages recover from a dev module the server refused; see its TSDoc. */
export { recoverRefusedImport } from './hmr/client/refused-import.ts';
export { getHmrUpdateBatch } from './hmr/client/hmr-update-batch.ts';
export { DEV_PAGE_REFETCH_HEADER } from './adapters/shared/http/dev-html.ts';
export { manageWindowScroll, type ManageWindowScrollOptions, type WindowScrollBehavior } from './client/scroll.ts';
export {
	applyViewTransitionNames,
	clearViewTransitionNames,
	ensureRootViewTransitionStyles,
	navigationHasNamedViewTransitions,
} from './client/view-transitions.ts';
export { ensurePageConfigLayouts } from './eco/page-layout-normalization.ts';
export { isSameBrowserBuild } from './router/client/browser-build.ts';
export { type DefineDevToolOptions, defineDevTool } from './dev-toolbar/define-dev-tool.ts';
export {
	DEV_MANIFEST_ELEMENT_ID,
	type DevManifestAsset,
	type DevManifestPageBrowserGraph,
	type EcoDevManifest,
} from './dev-toolbar/dev-toolbar-manifest-contract.ts';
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
	getFormNavigationDecision,
	getLinkNavigationDecision,
	getNavigableHrefFromClick,
	getNavigableHrefFromSubmit,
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

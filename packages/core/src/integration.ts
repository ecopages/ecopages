/**
 * The renderer contract: what an Integration's serve half (its `./serve` entry) builds a renderer with.
 *
 * @remarks
 * Every export loads no bundler, compiler or dev code, so a production start can load it.
 * `@ecopages/core/integration/build` holds the build half. `scripts/check-portability.ts` walks the Integrations'
 * `./serve` entries, which import this one.
 */
export { shouldLogPageFailure } from './errors/http-error-page-contract.ts';
export {
	APP_BROWSER_CLIENT_BUNDLE_ID,
	type AssetDefinition,
	AssetFactory,
	type AssetProcessingIntegration,
	type AssetResolver,
	type BundleProfile,
	type ContentScriptAsset,
	type FileAssetSource,
	type ProcessedAsset,
	type ScriptAsset,
} from './assets/asset-processing-service/index.ts';
export type { AppRuntime } from './config/assembly/app-runtime.ts';
export { locateFileAssetSource } from './assets/asset-processing-service/file-asset-source.ts';
export { sourceKeyDir, type SourceKeys } from './utils/source-key.ts';
export { contentHash } from './utils/content-hash.ts';
/** @internal Records the clicks made on an Island Host before it hydrates. */
export { EARLY_CLICK_RECORDER, EARLY_CLICKS_ATTRIBUTE } from './client/early-events.ts';
export { findLostInJson, type LostInJson } from './utils/lost-in-json.ts';
export { normalizeBasePath } from './utils/base-path.ts';
export { ECO_DOCUMENT_OWNER_ATTRIBUTE } from './router/client/navigation-coordinator.ts';
export { requireAppRuntime } from './utils/app-runtime.ts';
/** @internal For the server components of `@ecopages/react`, whose one route runs the middleware of the function a call names. */
export { flattenMiddleware, isAnyoneStage, isGuardStage } from './middleware/create-middleware.ts';
/** @internal See {@link flattenMiddleware}. */
export { runMiddlewareChain } from './adapters/shared/http/run-middleware-chain.ts';
/** @internal For the server components of `@ecopages/react`, whose calls keep the cross-site check when an app turns `csrf` off. */
export { assertTrustedOrigins, refuseCrossSiteRequest } from './adapters/shared/http/request-origin.ts';
/** @internal For the server components of `@ecopages/react`, which reads a body only after a function's own access check. */
export { readSchemaBody } from './adapters/shared/http/schema-body.ts';
export { defineServeIntegration } from './plugins/define-integration.ts';
export type {
	AnyIntegrationPlugin,
	IntegrationRendererBase,
	IntegrationRendererFactory,
	IntegrationRuntimeContext,
	ServeIntegration,
	ServerDomInstaller,
	ServerDomSurfaceKind,
} from './plugins/integration-plugin.ts';
export {
	type ForeignChildInterceptionInput,
	type ForeignChildInterceptionResult,
	getComponentRenderContext,
	runWithComponentRenderContext,
	type WrapContent,
} from './eco/component-render-context.ts';
export { addTriggerAttribute } from './eco/component-render-output.ts';
export { type ContentWrapper, isHiddenTag, placeLazyTriggers, TRIGGER_ROOT_TAG } from './eco/lazy-trigger-root.ts';
export { ensurePageConfigLayouts } from './eco/page-layout-normalization.ts';
export { moveMdxMetadataOntoPage } from './eco/mdx-page-metadata.ts';
export {
	collectJsxExtensions,
	createJsxImportSourcePragma,
	filterJsxSourceExtensions,
	isJsxSourceExtension,
	readJsxImportSourcePragma,
} from './plugins/jsx-import-source.utils.ts';
export {
	resolveDocumentShellLayouts,
	resolveInnermostPageLayout,
	resolveLayoutEntryProps,
	resolveRenderLayouts,
	resolvePageLayoutComponents,
	type DocumentShellLayoutResolutionInput,
	type LayoutShellPropsContext,
} from './route-renderer/orchestration/document-shell/layout-shell-props.service.ts';
export { LayoutChildrenNotRenderedError } from './route-renderer/orchestration/document-shell/layout-children-not-rendered-error.ts';
export { getStylesheetKinds, type StylesheetKinds } from './plugins/stylesheet-kinds.ts';
export { installConfiguredServerDom } from './plugins/server-dom.ts';
export {
	CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES,
	CustomElementScriptPreloader,
	type CustomElementScriptPreloadScopeState,
	type CustomElementSsrPreloadComponent,
	invalidateCustomElementScriptPreload,
	type SsrScriptAssignment,
	type SsrScriptPreload,
	type SsrScriptPreloadDeclaration,
	type SsrScriptPreloaderInit,
} from './route-renderer/orchestration/custom-element-scripts/custom-element-script-preloader.ts';
export {
	type ComposedPage,
	type DocumentShellLayoutInput,
} from './route-renderer/orchestration/document-shell/document-shell-render.service.ts';
export { awaitForeignChildren } from './route-renderer/orchestration/foreign-child/await-foreign-children.ts';
export { waitForContent } from './route-renderer/orchestration/streaming/wait-for-content.ts';
export {
	type QueuedForeignSubtreeResolutionContext,
	type ResolveForeignSubtreeTokens,
} from './route-renderer/orchestration/foreign-child/foreign-subtree-execution.service.ts';
export {
	createIntegrationRenderer,
	type HtmlDocumentContribution,
	type HtmlDocumentContributionContext,
	IntegrationRenderer,
	type IntegrationRendererHookFactory,
	type IntegrationRendererHookFactoryOptions,
	type IntegrationRendererHooks,
	type IntegrationRendererOptions,
	type IslandClientAssets,
	type PageBrowserGraphContribution,
	type PageBrowserGraphContributionContext,
	type PageBrowserGraphDeclaration,
	type PageClientBrowserAssets,
	type PageClientBuildEntry,
	type PageClientPlan,
	selectHydrationIslandEntries,
} from './route-renderer/orchestration/integration-renderer.ts';
export { StringMarkupRenderer } from './route-renderer/orchestration/string-markup-renderer.ts';
export type { LateFrame, RenderDelivery, StreamedRender } from './types/streamed-render.ts';
export {
	attachEcoFileMetadataToConfig,
	collectComponentConfigFilePaths,
} from './route-renderer/page-loading/file-scoped-dependency-components.ts';
export { RouteRendererFactory } from './route-renderer/route-renderer.ts';
export type * from './types/integration-types.ts';
export {
	getEcopagesEnv,
	isDevelopmentRuntime,
	isEcopagesEnvDisabled,
	isEcopagesEnvEnabled,
	isProductionRuntime,
	type EcopagesBooleanEnvironmentVariable,
	type EcopagesEnvironmentVariable,
} from './environment.ts';

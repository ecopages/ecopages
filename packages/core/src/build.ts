/** @internal For `@ecopages/react`; another Integration uses `createForeignBoundaryPlugin` of `@ecopages/core/integration/browser-graph`. */
export {
	type ForeignBoundaryRewriteOptions,
	rewriteForeignImports,
} from './build/browser-graph/foreign-boundary-rewrite.ts';
/** @internal For the browser graph of `@ecopages/react`. */
export { resolveLocalModulePath } from './build/browser-graph/local-module-path.ts';
/** @internal For `@ecopages/react`; another Integration uses `removeServerOnlyCode` of `@ecopages/core/integration/browser-graph`. */
export {
	analyzeReachability,
	type AnalyzeReachabilityOptions,
	type ReachabilityResult,
} from './build/browser-graph/reachability-analyzer.ts';
/** @internal For the browser graph of `@ecopages/react`. */
export { isServerOnlySpecifier } from './build/browser-graph/server-only-specifier.ts';
export { findJsxExtensionOwner, getHostScopedJsxOwnershipPlugins } from './build/browser/jsx-ownership-plugins.ts';
export { isLitStaticRenderWorkerThread } from './build/browser/lit-static-render-worker-context.ts';
export { restoreProductionBrowserBuild } from './adapters/shared/runtime/restore-production-browser-build.ts';
export {
	type BuildAdapter,
	type BuildExecutor,
	type BuildOptions,
	type BuildResult,
	resolveIntegrationDependencies,
	setupAppRuntimeIntegrations,
	setupAppRuntimePlugins,
	teardownAppRuntimeIntegrations,
} from './build/build-adapter.ts';
export {
	CONTENT_COMPONENT_VIRTUAL_MODULE_PATTERN,
	CONTENT_SERVER_VIRTUAL_MODULE_PATTERN,
	CONTENT_VIRTUAL_MODULE_PATTERN,
	CONTENT_VIRTUAL_MODULE_PREFIX,
	isContentServerVirtualModule,
	parseCollectionSpecifier,
	type ParsedCollectionSpecifier,
} from './build/contracts/content-virtual-modules.ts';
export { isServerOnlyModuleSpecifier } from './utils/file-roles.ts';
export { isNodeBuiltinSpecifier } from './utils/node-builtin.ts';
export { shouldBuildPagesUnifiedGraph } from './build/cache/pages-unified-graph-build.ts';
export { BuildQueue } from './build/runtime/build-queue.ts';
export { parseModuleSource, recordModuleTransformProfile } from './cache/index.ts';
export { GENERATED_BASE_PATHS, RESOLVED_ASSETS_DIR } from './constants.ts';
export {
	ECOPAGES_DEV_RESTART_EXIT_CODE,
	ECOPAGES_DEV_RESTART_REASON_ENV,
	ECOPAGES_DEV_WATCH_ENV,
	getDevEnvFileNames,
	resolveDevelopmentRecoveryWatch,
} from './dev/development-restart.ts';
export {
	createRequestPipelineMetricsState,
	recordMdxTransform,
	type RequestPipelineMetricsState,
} from './diagnostics/request-pipeline-metrics.ts';
export { attributeMdxComponentIdentity, readExportedComponentIdentities } from './plugins/eco-component-meta-plugin.ts';
export { toPackageRootSpecifier } from './plugins/package-specifier.ts';
export {
	loadTsconfigPathPrefixes,
	matchesTsconfigPathPrefix,
	resolveProjectModulePath,
} from './plugins/tsconfig-import-resolver.ts';
export {
	ENTRY_COMMAND_FLAGS,
	getEntryCommandFlagNames,
	type EntryCommandFlagName,
} from './utils/entry-command-flags.ts';
export { toRootRelativePath } from './utils/root-relative-path.ts';
export { isPathInside } from './utils/path-containment.ts';
export { CLIENT_OUTPUT_DIR, SERVER_BUNDLE_DIR, SERVER_BUNDLE_FILENAME } from './utils/resolve-entry-file.ts';
export {
	getEcopagesEnv,
	isDevelopmentRuntime,
	isEcopagesEnvDisabled,
	isEcopagesEnvEnabled,
	type EcopagesBooleanEnvironmentVariable,
	type EcopagesEnvironmentVariable,
} from './environment.ts';
/** @internal For the server components of `@ecopages/react`, which also finds server functions in linked packages. */
export { resolveWorkspacePackageWatchRoots } from './watchers/workspace-package-watch-roots.ts';
/** @internal For the server components of `@ecopages/react`, which follows a server part's imports into linked packages. */
export { resolveBarePackageBrowserEntry } from './plugins/tsconfig-import-resolver.ts';
/** @internal For the server components of `@ecopages/react`, which follow what a server module uses. */
export { walkScopedReferences } from './build/browser-graph/scope-walk.ts';
/** @internal For the server components of `@ecopages/react`, which leave out what only an island uses. */
export { planStrippedImportCleanup } from './build/browser-graph/stripped-import-cleanup.ts';

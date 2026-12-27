/**
 * Build helpers the official Integrations and the Tailwind presets of the official stylesheet Processors share with core. They
 * are not public API and change without notice.
 *
 * @remarks
 * Another Integration uses `createForeignBoundaryPlugin` and `removeServerOnlyCode` of
 * `@ecopages/core/integration/browser-graph`.
 */
export {
	type ForeignBoundaryRewriteOptions,
	rewriteForeignImports,
} from '../build/browser-graph/foreign-boundary-rewrite.ts';
export { resolveLocalModulePath } from '../build/browser-graph/local-module-path.ts';
export {
	analyzeReachability,
	type AnalyzeReachabilityOptions,
	type ReachabilityResult,
} from '../build/browser-graph/reachability-analyzer.ts';
export { walkScopedReferences } from '../build/browser-graph/scope-walk.ts';
export { isServerOnlySpecifier } from '../build/browser-graph/server-only-specifier.ts';
export { planStrippedImportCleanup } from '../build/browser-graph/stripped-import-cleanup.ts';
export {
	assertTailwindModuleAllowed,
	resolveTailwindModule,
	resolveTailwindStylesheet,
} from '../plugins/tailwind-files.ts';
export { resolveWorkspacePackageWatchRoots } from '../watchers/workspace-package-watch-roots.ts';

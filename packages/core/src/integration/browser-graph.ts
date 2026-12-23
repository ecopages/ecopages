/**
 * What an Integration that hydrates applies to the modules of its browser graph before it compiles them.
 *
 * @remarks
 * The build half of an Integration imports it. A production start never loads it.
 */
export {
	createForeignBoundaryPlugin,
	type ForeignBoundaryGraph,
	type ForeignBoundaryPluginOptions,
} from '../build/browser-graph/foreign-boundary-plugin.ts';
export {
	type ForeignBoundaryRewriteOptions,
	rewriteForeignImports,
} from '../build/browser-graph/foreign-boundary-rewrite.ts';
export { type ForeignBoundary, foreignBoundaryVariant } from '../build/browser-graph/foreign-boundary.ts';
export { createForeignModuleReader, type ForeignModule } from '../build/browser-graph/foreign-module.ts';
export { resolveLocalModulePath } from '../build/browser-graph/local-module-path.ts';
export { analyzeReachability, type ReachabilityResult } from '../build/browser-graph/reachability-analyzer.ts';
export type { RequestedExports } from '../build/browser-graph/reachability-export-names.ts';
export {
	removeServerOnlyCode,
	type RemoveServerOnlyCodeOptions,
} from '../build/browser-graph/remove-server-only-code.ts';
export { isServerOnlySpecifier } from '../build/browser-graph/server-only-specifier.ts';

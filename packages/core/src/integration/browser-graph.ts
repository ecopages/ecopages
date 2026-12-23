/**
 * What an Integration that hydrates applies to the modules of its browser graph before it compiles them.
 *
 * @remarks
 * The build half of an Integration imports it. A production start never loads it.
 */
export { analyzeReachability, type ReachabilityResult } from '../build/browser-graph/reachability-analyzer.ts';
export type { RequestedExports } from '../build/browser-graph/reachability-export-names.ts';
export {
	removeServerOnlyCode,
	type RemoveServerOnlyCodeOptions,
} from '../build/browser-graph/remove-server-only-code.ts';
export { isServerOnlySpecifier } from '../build/browser-graph/server-only-specifier.ts';
export { collectLexicalDeclarations, walkScopedReferences } from '../build/browser-graph/scope-walk.ts';

/**
 * @module ReachabilityAnalyzer
 *
 * This module is responsible for performing static analysis on Ecopages client components
 * using the Oxc AST parser. It computes a strict "reachability graph" of all JavaScript/TypeScript
 * dependencies (imports, variables, functions, and classes) that begin from explicit client roots.
 */

import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import type { ParseResult } from 'oxc-parser';
import { resolveFallbackClientRoots } from './reachability-fallback-roots.ts';
import { buildTopLevelIndex } from './reachability-top-level-index.ts';
import { runReachabilityTraversal } from './reachability-traverse.ts';
import type { RequestedExports } from './reachability-export-names.ts';

/**
 * Represents the computed results of a reachability analysis pass.
 */
export type ReachabilityResult = {
	reachableImports: Map<string, Set<string> | '*'>;
	reachableDeclarations: Set<unknown>;
	isFallbackRoots: boolean;
	analyzed: boolean;
};

function emptyReachabilityResult(isFallbackRoots: boolean): ReachabilityResult {
	return {
		reachableImports: new Map(),
		reachableDeclarations: new Set(),
		isFallbackRoots,
		analyzed: false,
	};
}

export type AnalyzeReachabilityOptions = {
	/** The parse of `source`, when the caller already has it. */
	program?: ParseResult['program'];
	/** The exports the module's importers use, which are roots of a module without client roots. */
	requestedExports?: RequestedExports;
	/** Functions of the framework whose top-level call is a client root too. */
	clientRootCallees?: readonly string[];
};

/**
 * Finds the imports and declarations of a module that its browser code needs.
 *
 * @remarks
 * It starts from the module's client roots: the options of an `eco.page()`, `eco.component()` or `eco.layout()` call
 * that run in the browser, and the calls of {@link AnalyzeReachabilityOptions.clientRootCallees}. A module without one
 * starts from its exports.
 */
export function analyzeReachability(
	source: string,
	filename: string,
	{ program, requestedExports, clientRootCallees = [] }: AnalyzeReachabilityOptions = {},
): ReachabilityResult {
	let resolvedProgram: ParseResult['program'];

	if (program) {
		resolvedProgram = program;
	} else {
		try {
			resolvedProgram = parseModuleSource(filename, source).program;
		} catch {
			return emptyReachabilityResult(true);
		}
	}

	const index = buildTopLevelIndex(resolvedProgram, clientRootCallees);
	const potentialClientRoots = index.clientRoots;
	const isFallbackRoots = resolveFallbackClientRoots(resolvedProgram, potentialClientRoots, requestedExports);

	const { reachableImports, reachableDeclarations } = runReachabilityTraversal(
		potentialClientRoots,
		index.topLevelImports,
		index.topLevelDeclarations,
		requestedExports,
	);

	return {
		reachableImports,
		reachableDeclarations,
		isFallbackRoots,
		analyzed: true,
	};
}

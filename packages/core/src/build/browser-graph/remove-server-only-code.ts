import type { ParseResult } from 'oxc-parser';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import type { EcoBuildOnTransformResult } from '../contracts/build-types.ts';
import { createMappedSourceTransformResult } from '../mapped-source-transform.ts';
import { collectImportTransformEdits } from './forbidden-imports.ts';
import { analyzeReachability } from './reachability-analyzer.ts';
import type { RequestedExports } from './reachability-export-names.ts';
import { collectServerOnlyPageCode } from './server-only-page-options.ts';
import { applySourceEdits } from './source-edits.ts';
import { planStrippedImportCleanup } from './stripped-import-cleanup.ts';

export type RemoveServerOnlyCodeOptions = {
	/**
	 * The exports the module's importers use, when the build knows them.
	 *
	 * @remarks
	 * Without it, a named export that needs a server-only import becomes a function that throws when the browser calls
	 * it. A production build that finds browser code using one fails and names it.
	 */
	requestedExports?: RequestedExports;
	/** The parse of `source`, when the caller already has it. The caller then handles its errors. */
	program?: ParseResult['program'];
	/** Functions of the framework whose top-level call is browser code, by the name the module calls, such as `lazy`. */
	clientRootCallees?: readonly string[];
};

/**
 * Removes from a browser module what must not reach the browser: server-only imports, server-only `eco.page()`
 * options, and the top-level code only they used.
 *
 * @remarks
 * Every edit is planned on the one parse of `source`, so error positions point into it, and the map leads back to it.
 *
 * The map holds `source` as it was, with the server-only code. Never publish it: browser builds write no maps.
 *
 * @param moduleId - The path of the module. The query of a module id is left out.
 * @returns The browser code with its source map, or `undefined` when there is nothing to remove.
 * @throws When code the browser module needs uses a server-only import, and when `source` does not parse, since
 * nothing then shows what it holds.
 */
export function removeServerOnlyCode(
	source: string,
	moduleId: string,
	{ requestedExports, program: parsedProgram, clientRootCallees = [] }: RemoveServerOnlyCodeOptions = {},
): EcoBuildOnTransformResult | undefined {
	const filename = moduleId.replace(/\?[^/]*$/, '');
	const program = parsedProgram ?? parseOrThrow(source, filename);
	const reachability = analyzeReachability(source, filename, { program, requestedExports, clientRootCallees });

	const strippedBindings = new Map<string, string>();
	const editedImports = new Set<unknown>();
	const strippedCalls = new Map<unknown, string>();
	const importEdits = collectImportTransformEdits(program, {
		filename,
		reachability,
		strippedBindings,
		editedImports,
		strippedCalls,
	});
	const pageCode = collectServerOnlyPageCode(program);
	const cleanupEdits = planStrippedImportCleanup({
		program,
		source,
		filename,
		strippedNodes: pageCode.strippedNodes,
		strippedBindings,
		editedImports,
		strippedCalls,
		requestedExports,
		clientRootCallees,
	});

	const edits = [...importEdits, ...pageCode.edits, ...cleanupEdits];
	if (edits.length === 0) return undefined;
	return createMappedSourceTransformResult(source, filename, (edited) => applySourceEdits(edited, edits));
}

function parseOrThrow(source: string, filename: string): ParseResult['program'] {
	const { program, errors } = parseModuleSource(filename, source);
	const error = errors.find(({ severity }) => severity === 'Error');
	if (!error) return program;
	throw new Error(
		`[ecopages] ${filename} does not parse, so its server-only code cannot be removed: ${error.message}\n${error.codeframe ?? ''}`,
	);
}

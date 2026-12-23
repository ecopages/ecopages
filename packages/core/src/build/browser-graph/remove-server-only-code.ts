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
	/** The exports the module's importers use; without it every export is kept. */
	requestedExports?: RequestedExports;
	/** The parse of `source`, when the caller already has it. */
	program?: ParseResult['program'];
};

/**
 * Removes from a browser module what must not reach the browser: server-only imports, server-only `eco.page()`
 * options, and the top-level code only they used.
 *
 * @remarks
 * Every edit is planned on the one parse of `source`, so error positions point into it, and the map leads back to it.
 *
 * @returns The browser code with its source map, or `undefined` when there is nothing to remove or `source` does not
 * parse.
 * @throws When code the browser module needs uses a server-only import.
 */
export function removeServerOnlyCode(
	source: string,
	filename: string,
	{ requestedExports, program: parsed }: RemoveServerOnlyCodeOptions = {},
): EcoBuildOnTransformResult | undefined {
	let program = parsed;
	if (!program) {
		try {
			program = parseModuleSource(filename, source).program;
		} catch {
			return undefined;
		}
	}

	const reachability = analyzeReachability(source, filename, program, requestedExports);

	const strippedBindings = new Map<string, string>();
	const editedImports = new Set<unknown>();
	const importEdits = collectImportTransformEdits(program, {
		filename,
		reachability,
		strippedBindings,
		editedImports,
	});
	const pageCode = collectServerOnlyPageCode(program);
	const cleanupEdits = planStrippedImportCleanup({
		program,
		source,
		filename,
		strippedNodes: pageCode.strippedNodes,
		strippedBindings,
		editedImports,
		requestedExports,
	});

	const edits = [...importEdits, ...pageCode.edits, ...cleanupEdits];
	if (edits.length === 0) return undefined;
	return createMappedSourceTransformResult(source, filename, (edited) => applySourceEdits(edited, edits));
}

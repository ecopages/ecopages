/**
 * AST walk that prunes forbidden imports.
 */

import type { ReachabilityResult } from './reachability-analyzer.ts';
import { isServerOnlySpecifier } from './server-only-specifier.ts';
import { walkAstNodes } from './ast-walk.ts';
import type { SourceEdit } from './source-edits.ts';

export type WalkImportsContext = {
	filename: string;
	reachability: ReachabilityResult;
	edits: SourceEdit[];
	/** Receives the local name of each removed value binding, mapped to its import specifier. */
	strippedBindings: Map<string, string>;
	/** Receives each import declaration that gets an edit. */
	editedImports: Set<unknown>;
	/** Receives each `import()` and `require()` that gets an edit, mapped to its specifier. */
	strippedCalls: Map<unknown, string>;
};

function pruneForbiddenSpecifier(
	node: { start: number; end: number },
	ctx: WalkImportsContext,
	specifier: string,
	message: string,
	replacement: string,
	bindings: readonly string[] = [],
): void {
	const reachableRules = ctx.reachability.reachableImports.get(specifier);
	if (reachableRules && !ctx.reachability.isFallbackRoots) {
		const used = bindings.length > 0 ? ` (${bindings.map((name) => `'${name}'`).join(', ')})` : '';
		throw new Error(
			`[Ecopages Client Reachability] ${message} at ${ctx.filename}:${node.start}. This server-only import${used} is reachable from a render function, which runs in the browser. Move the code that uses it into a '.server' module and call it only from server-only Page options such as props. A layout entry's props factory is server-only only when the entry is written inline in eco.page({ layout }), not when it is declared in a variable.`,
		);
	}
	ctx.edits.push({ start: node.start, end: node.end, replacement });
}

function recordStrippedBindings(node: any, specifier: string, ctx: WalkImportsContext): void {
	if (node.importKind === 'type') return;
	for (const specifierNode of node.specifiers ?? []) {
		if (specifierNode.importKind !== 'type') {
			ctx.strippedBindings.set(specifierNode.local.name, specifier);
		}
	}
}

function handleImportDeclaration(node: any, ctx: WalkImportsContext): boolean {
	const specifier = node.source.value as string;
	if (!isServerOnlySpecifier(specifier)) return true;

	const bindings = (node.specifiers ?? []).map((specifierNode: any) => specifierNode.local.name as string);
	pruneForbiddenSpecifier(node, ctx, specifier, `Forbidden client import '${specifier}'`, '', bindings);
	recordStrippedBindings(node, specifier, ctx);
	ctx.editedImports.add(node);
	return true;
}

function handleExportNamedDeclaration(node: any, ctx: WalkImportsContext): boolean {
	const specifier = node.source.value as string;
	if (isServerOnlySpecifier(specifier)) {
		pruneForbiddenSpecifier(node, ctx, specifier, `Forbidden client export from '${specifier}'`, '');
	}
	return true;
}

function handleExportAllDeclaration(node: any, ctx: WalkImportsContext): boolean {
	const specifier = node.source.value as string;
	if (isServerOnlySpecifier(specifier)) {
		pruneForbiddenSpecifier(node, ctx, specifier, `Forbidden client export * from '${specifier}'`, '');
	}
	return true;
}

function handleImportExpression(node: any, ctx: WalkImportsContext): boolean {
	if (!node.source?.value) return false;

	const specifier = node.source.value as string;
	if (isServerOnlySpecifier(specifier)) {
		pruneForbiddenSpecifier(
			node,
			ctx,
			specifier,
			`Forbidden dynamic import('${specifier}')`,
			'Promise.resolve({})',
		);
		ctx.strippedCalls.set(node, specifier);
	}
	return true;
}

function handleRequireCall(node: any, ctx: WalkImportsContext): void {
	const arg = node.arguments?.[0];
	if (!arg || (arg.type !== 'StringLiteral' && arg.type !== 'Literal') || typeof arg.value !== 'string') {
		return;
	}

	const specifier = arg.value;
	if (isServerOnlySpecifier(specifier)) {
		pruneForbiddenSpecifier(node, ctx, specifier, `Forbidden require('${specifier}')`, '({})');
		ctx.strippedCalls.set(node, specifier);
	}
}

/**
 * Walks a parsed program and collects import-pruning edits.
 */
export function collectImportTransformEdits(program: any, ctx: Omit<WalkImportsContext, 'edits'>): SourceEdit[] {
	const edits: SourceEdit[] = [];
	const fullCtx: WalkImportsContext = { ...ctx, edits };

	walkAstNodes(program, (node) => {
		if (node.type === 'ImportDeclaration') {
			return handleImportDeclaration(node, fullCtx);
		}

		if (node.exportKind === 'type' && node.source) return true;

		if (node.type === 'ExportNamedDeclaration' && node.source) {
			return handleExportNamedDeclaration(node, fullCtx);
		}

		if (node.type === 'ExportAllDeclaration' && node.source) {
			return handleExportAllDeclaration(node, fullCtx);
		}

		if (node.type === 'ImportExpression') {
			return handleImportExpression(node, fullCtx);
		}

		if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === 'require') {
			handleRequireCall(node, fullCtx);
		}

		return false;
	});

	return edits;
}

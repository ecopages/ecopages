import { parseModuleSource } from '@ecopages/core/build';
import { walkScopedReferences } from '@ecopages/core/internal/build';
import MagicString, { type SourceMap } from 'magic-string';
import type { CallExpression, Expression, Program } from 'oxc-parser';
import { SCRIPT_EXTENSION } from '../solid.constants.ts';

/** A call of Solid's `lazy`, with the specifier it imports when the call is in a form this package reads. */
export type LazyCall = { call: CallExpression; specifier: string | undefined };

/** The local names of `lazy` and of the namespaces of `solid-js`. */
function findSolidBindings(program: Program): { lazy: Set<string>; namespaces: Set<string> } {
	const lazy = new Set<string>();
	const namespaces = new Set<string>();
	for (const statement of program.body) {
		if (statement.type !== 'ImportDeclaration' || statement.source.value !== 'solid-js') continue;
		for (const specifier of statement.specifiers) {
			if (specifier.type === 'ImportNamespaceSpecifier') namespaces.add(specifier.local.name);
			if (specifier.type !== 'ImportSpecifier') continue;
			const { imported, local } = specifier;
			if ((imported.type === 'Literal' ? imported.value : imported.name) === 'lazy') lazy.add(local.name);
		}
	}
	return { lazy, namespaces };
}

/** The value a loader returns: the body of `() => value` or of `() => { return value; }`. */
function returnedBy(loader: Expression): Expression | null | undefined {
	if (loader.type !== 'ArrowFunctionExpression' && loader.type !== 'FunctionExpression') return undefined;
	const { body } = loader;
	if (body?.type !== 'BlockStatement') return body;
	const [only] = body.body;
	return body.body.length === 1 && only?.type === 'ReturnStatement' ? only.argument : undefined;
}

/** The specifier of `lazy(() => import('specifier'))`. */
function readSpecifier({ arguments: [loader] }: CallExpression): string | undefined {
	if (!loader || loader.type === 'SpreadElement') return undefined;
	const value = returnedBy(loader);
	if (value?.type !== 'ImportExpression') return undefined;
	const { source } = value;
	if (source.type === 'Literal') return typeof source.value === 'string' ? source.value : undefined;
	if (source.type !== 'TemplateLiteral' || source.expressions.length > 0) return undefined;
	return source.quasis[0]?.value.cooked ?? undefined;
}

/**
 * The calls of the `lazy` a module imports from `solid-js`.
 *
 * @remarks
 * A module that does not parse has none: the compiler reports it. Non-script extensions such as `.mdx` hold
 * preserved JSX from the MDX loader and are parsed as JSX.
 */
export function findLazyCalls(file: string, code: string): LazyCall[] {
	if (!code.includes('lazy') || !code.includes('solid-js')) return [];
	const { program, errors } = parseModuleSource(file, code, SCRIPT_EXTENSION.test(file) ? {} : { lang: 'jsx' });
	if (errors.length > 0) return [];
	const { lazy, namespaces } = findSolidBindings(program);
	if (lazy.size === 0 && namespaces.size === 0) return [];
	const calls: LazyCall[] = [];
	const byCallee = new Map<unknown, CallExpression>();
	for (const statement of program.body) {
		if (statement.type === 'ImportDeclaration') continue;
		walkScopedReferences(statement, {
			onNode: (node) => {
				if (node.type !== 'CallExpression') return false;
				const { callee } = node;
				if (callee.type === 'Identifier') byCallee.set(callee, node);
				if (callee.type === 'MemberExpression' && !callee.computed && callee.property.name === 'lazy') {
					byCallee.set(callee.object, node);
				}
				return false;
			},
			onReference: (name, node) => {
				const call = byCallee.get(node);
				if (!call) return;
				const isMember = call.callee !== node;
				if (!(isMember ? namespaces : lazy).has(name)) return;
				calls.push({ call, specifier: readSpecifier(call) });
			},
		});
	}
	return calls;
}

/**
 * Gives each call the module id Solid's server render asks its asset manifest for, as the third argument of `lazy`.
 *
 * @param toModuleId - The id of a call, from the specifier it imports and its line.
 * @returns `undefined` when the module has no call that needs one.
 */
export function addLazyModuleIds(
	file: string,
	code: string,
	toModuleId: (specifier: string | undefined, line: number) => string,
): { code: string; map: SourceMap } | undefined {
	const source = new MagicString(code);
	for (const { call, specifier } of findLazyCalls(file, code)) {
		const args = call.arguments;
		const last = args.at(-1);
		if (!last || args.length > 2 || args.some((argument) => argument.type === 'SpreadElement')) continue;
		const line = code.slice(0, call.start).split('\n').length;
		const id = JSON.stringify(toModuleId(specifier, line));
		source.appendLeft(last.end, args.length === 1 ? `, undefined, ${id}` : `, ${id}`);
	}
	if (!source.hasChanged()) return undefined;
	return { code: source.toString(), map: source.generateMap({ source: file, includeContent: true, hires: true }) };
}

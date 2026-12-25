/**
 * Codemod: migrate-react-html-template
 *
 * Ecopages writes the page data of a hydrating React Page itself, so `EcoPropsScript` and `pageModuleUrl` are gone.
 *
 * Before:
 *   import { EcoPropsScript } from '@ecopages/react-router';
 *   render: ({ children, headContent, pageProps, pageModuleUrl }) => (
 *     <html>
 *       <head>
 *         {headContent}
 *         <EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />
 *       </head>
 *       <body>{children}</body>
 *     </html>
 *   )
 *
 * After:
 *   render: ({ children, headContent }) => (
 *     <html>
 *       <head>{headContent}</head>
 *       <body>{children}</body>
 *     </html>
 *   )
 *
 * It does not edit `<body>`: which component is the Layout of a Page, and what it renders, does not show in its source.
 * The CLI prints that step after the run.
 */

import type { API, ASTPath, Collection, FileInfo, JSCodeshift, JSXElement } from 'jscodeshift';
import {
	applyEdits,
	isNode,
	lineOf,
	offsetsOf,
	parseOptions,
	removeNode,
	type Edit,
	type NodeLike,
	type Offsets,
} from './source-edits.ts';

export const parser = 'tsx';

type Context = { root: Collection; source: string; pos: Offsets; edits: Edit[] };

const ROUTER_SOURCE = /^@ecopages\/react-router(?:\/|$)/;
const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const UP_TO_COMMA = /^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*,/;

export default function transformer(file: FileInfo, api: API): string | null {
	const { source, path } = file;
	if (!/EcoPropsScript|pageModuleUrl/.test(source)) return null;
	const j = api.j.withParser(/\.[cm]?ts$/.test(path) ? 'ts' : 'tsx');
	const result = removePropsScript(j, source);
	const root = j(result, parseOptions());
	for (const name of ['EcoPropsScript', 'pageModuleUrl']) {
		const lines = findLines(root, name);
		if (lines.length > 0) {
			api.report(
				`${name} is gone, and this file still names it (line ${lines.join(', ')}). Remove it by hand: Ecopages writes the page data itself.`,
			);
		}
	}
	return result === source ? null : result;
}

/** The lines where code names `name`, in any form: a value, a type, a property or a string. */
function findLines(root: Collection, name: string): number[] {
	const lines = new Set<number>();
	const visit = (node: NodeLike) => {
		if (node.name === name || (/^(?:String)?Literal$/.test(node.type) && node.value === name)) {
			const line = lineOf(node);
			if (line) lines.add(line);
		}
		for (const child of childrenOf(node)) visit(child);
	};
	visit(root.get().node as NodeLike);
	return [...lines].sort((a, b) => a - b);
}

function tagName(element: JSXElement): string | undefined {
	const { name } = element.openingElement;
	return name.type === 'JSXIdentifier' ? name.name : undefined;
}

/** Removes `EcoPropsScript`, its import and the parameters only it read. */
function removePropsScript(j: JSCodeshift, source: string): string {
	const context: Context = { root: j(source, parseOptions()), source, pos: offsetsOf(source), edits: [] };
	const { root, pos, edits } = context;
	const specifiers = root.find(j.ImportSpecifier).filter((path) => {
		const declaration = path.parent.node as { source: { value: unknown } };
		return path.node.imported.name === 'EcoPropsScript' && ROUTER_SOURCE.test(String(declaration.source.value));
	});
	const removed = new Set<unknown>();
	const functions = new Set<NodeLike>();

	specifiers.forEach((specifier) => {
		const local = String(specifier.node.local?.name ?? 'EcoPropsScript');
		let uses = 0;
		root.find(j.JSXElement)
			.filter((path) => tagName(path.node) === local)
			.forEach((element) => {
				const target = findRemovable(element);
				if (!target) return;
				removed.add(target.node);
				edits.push(removeNode(source, pos, target.node as unknown as NodeLike));
				for (let parent = element.parent as ASTPath | null; parent; parent = parent.parent as ASTPath | null) {
					if (readPropsPattern(parent.node as unknown as NodeLike)) {
						functions.add(parent.node as unknown as NodeLike);
						break;
					}
				}
			});
		walk(root.get().node as NodeLike, removed, (node) => {
			if (/^(?:JSX)?Identifier$/.test(node.type) && node.name === local) uses++;
		});
		const named = specifier.node.local && specifier.node.local.name !== specifier.node.imported.name ? 1 : 0;
		const inImport = named || !specifier.node.local || specifier.node.local === specifier.node.imported ? 1 : 2;
		if (uses <= inImport) removeSpecifier(context, specifier as unknown as ASTPath);
	});

	for (const node of functions) removeUnreadProps(context, node, removed);
	return applyEdits(source, edits);
}

/** The node to take out for an element: itself inside JSX, or a whole `{condition && <Element />}`. */
function findRemovable(element: ASTPath): ASTPath | undefined {
	const parent = element.parent as ASTPath;
	const isJsx = (path: ASTPath) => path.node.type === 'JSXElement' || path.node.type === 'JSXFragment';
	if (isJsx(parent)) return element;
	const { node } = parent;
	if (node.type !== 'LogicalExpression' || node.operator !== '&&' || node.left.type !== 'Identifier')
		return undefined;
	const container = parent.parent as ASTPath;
	return container.node.type === 'JSXExpressionContainer' && isJsx(container.parent as ASTPath)
		? container
		: undefined;
}

/** The destructured first parameter of a function, when it names `pageModuleUrl` or `pageProps`. */
function readPropsPattern(node: NodeLike): NodeLike | undefined {
	const pattern = Array.isArray(node.params) ? (node.params[0] as unknown) : undefined;
	if (!isNode(pattern) || pattern.type !== 'ObjectPattern') return undefined;
	const names = (pattern.properties as NodeLike[]).map(propertyKey);
	return names.includes('pageModuleUrl') || names.includes('pageProps') ? pattern : undefined;
}

function propertyKey(property: NodeLike): string | undefined {
	return isNode(property.key) && !property.computed ? String(property.key.name) : undefined;
}

/**
 * Takes `pageModuleUrl`, and `pageProps` when the removed script read it, out of the parameter of a function that no
 * longer reads them.
 *
 * @remarks
 * `pageProps` stays beside a rest element, which would otherwise receive it.
 */
function removeUnreadProps(context: Context, node: NodeLike, removed: Set<unknown>): void {
	const pattern = readPropsPattern(node) as NodeLike;
	const properties = pattern.properties as NodeLike[];
	const hasRest = properties.some((property) => property.type === 'RestElement');
	const readsIn = (skipped: Set<unknown>, name: string) => {
		let reads = 0;
		walk(node, skipped, (child) => {
			if (child.type === 'Identifier' && child.name === name) reads++;
		});
		return reads;
	};
	const isUnread = (property: NodeLike) => {
		const key = propertyKey(property);
		if (key !== 'pageModuleUrl' && (key !== 'pageProps' || hasRest)) return false;
		const value =
			isNode(property.value) && property.value.type === 'AssignmentPattern'
				? property.value.left
				: property.value;
		if (!isNode(value) || value.type !== 'Identifier') return false;
		const local = String(value.name);
		const outside = new Set([...removed, property]);
		const isScriptProp = key === 'pageModuleUrl' || readsIn(new Set([property]), local) > 0;
		return isScriptProp && readsIn(outside, local) === 0;
	};
	removeFromList(context, properties, isUnread, pattern);
}

function removeSpecifier(context: Context, specifier: ASTPath): void {
	const declaration = specifier.parent.node as NodeLike;
	const all = declaration.specifiers as NodeLike[];
	if (all.length === 1) {
		context.edits.push(removeNode(context.source, context.pos, declaration));
		return;
	}
	const named = all.filter((candidate) => candidate.type === 'ImportSpecifier');
	if (named.length > 1) {
		removeFromList(context, named, (candidate) => candidate === (specifier.node as unknown), declaration);
		return;
	}
	const before = all[all.indexOf(named[0]) - 1];
	const end = context.source.indexOf('}', context.pos.end(named[0])) + 1;
	const start = context.pos.end(before);
	context.edits.push({ start, end, text: commentsIn(context.source.slice(start, end)) });
}

/**
 * Removes the items that match from a comma-separated list, each run of them up to its comma.
 *
 * @remarks
 * Every comment around an item stays: whether it is about the item or a neighbour does not show.
 */
function removeFromList(
	context: Context,
	items: NodeLike[],
	matches: (item: NodeLike) => boolean,
	list: NodeLike,
): void {
	const { edits, pos, source } = context;
	const drops = items.map(matches);
	const commaAfter = (item: NodeLike) => {
		const end = pos.end(item);
		return end + (source.slice(end, pos.end(list)).match(UP_TO_COMMA)?.[0].length ?? 0);
	};
	for (let first = 0; first < items.length; first++) {
		if (!drops[first]) continue;
		let last = first;
		while (drops[last + 1]) last++;
		const run = items.slice(first, last + 1);
		const end = commaAfter(items[last]);
		const comments = run
			.map((item, index) =>
				commentsIn(source.slice(pos.end(item), run[index + 1] ? pos.start(run[index + 1]) : end)),
			)
			.join('');
		edits.push({ ...withSpaceAround(source, pos.start(items[first]), end), text: comments });
		if (first > 0 && end === pos.end(items[last])) {
			const comma = commaAfter(items[first - 1]);
			edits.push({ start: comma - 1, end: comma, text: '' });
		}
		first = last;
	}
}

/** The comments in a piece of source between two nodes, each on a line of its own. */
function commentsIn(text: string): string {
	return (text.match(COMMENT) ?? []).map((comment) => `${comment}\n`).join('');
}

/** Widens a range to its lines when nothing else is on them, or to the space on one side of it. */
function withSpaceAround(source: string, start: number, end: number): { start: number; end: number } {
	const before = source.slice(0, start).match(/[ \t]*$/)?.[0].length ?? 0;
	const after = source.slice(end).match(/^[ \t]*/)?.[0].length ?? 0;
	const lineEnd = source.slice(end + after).match(/^\r?\n/)?.[0].length ?? 0;
	const startsLine = start === before || source[start - before - 1] === '\n';
	if (startsLine && lineEnd > 0) return { start: start - before, end: end + after + lineEnd };
	return startsLine || after > 0 ? { start, end: end + after } : { start: start - before, end };
}

/** Visits the nodes under `node`, without those in `skipped`, member names and the keys of plain properties. */
function walk(node: NodeLike, skipped: Set<unknown>, visit: (node: NodeLike) => void): void {
	if (skipped.has(node)) return;
	visit(node);
	const isName = (name: string) =>
		(name === 'property' || name === 'key') && !node.computed && node.type !== 'JSXMemberExpression';
	for (const child of childrenOf(node, isName)) walk(child, skipped, visit);
}

function childrenOf(node: NodeLike, isSkipped: (name: string) => boolean = () => false): NodeLike[] {
	return Object.entries(node)
		.filter(
			([name]) =>
				!/^(?:loc|original|comments|leadingComments|trailingComments|innerComments|tokens|extra)$/.test(name) &&
				!isSkipped(name),
		)
		.flatMap(([, value]) => value)
		.filter(isNode);
}

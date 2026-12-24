/**
 * Codemod: migrate-react-html-template
 *
 * Ecopages writes the page data of a hydrating React Page itself, and `<body>` belongs to the Html template.
 *
 * Before:
 *   // src/includes/html.tsx
 *   render: ({ children, metadata, headContent, pageProps, pageModuleUrl }) => (
 *     <html>
 *       <Head metadata={metadata}>
 *         {headContent}
 *         <EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />
 *       </Head>
 *       {children}
 *     </html>
 *   )
 *   // src/layouts/base-layout.tsx
 *   render: ({ children }) => <body><main>{children}</main></body>
 *
 * After:
 *   // src/includes/html.tsx
 *   render: ({ children, metadata, headContent }) => (
 *     <html>
 *       <Head metadata={metadata}>{headContent}</Head>
 *       <body>{children}</body>
 *     </html>
 *   )
 *   // src/layouts/base-layout.tsx
 *   render: ({ children }) => <><main>{children}</main></>
 *
 * `<body>` moves only as the plan of the CLI says (see `react-document-plan.ts`), so an app never ends with none or with
 * two. Run through jscodeshift alone, this transform has no plan and leaves `<body>` where it is.
 */

import path from 'node:path';
import type { API, ASTPath, Collection, FileInfo, JSCodeshift, JSXElement } from 'jscodeshift';
import {
	applyEdits,
	isNode,
	offsetsOf,
	parseOptions,
	removeNode,
	type Edit,
	type NodeLike,
	type Offsets,
} from './source-edits.ts';

export const parser = 'tsx';

/** Names the variable that holds the {@link DocumentPlan} of the run as JSON, which the CLI sets. */
export const PLAN_ENV = 'ECOPAGES_CODEMOD_DOCUMENT_PLAN';

export type DocumentPlan = {
	/** The Html template of the app. */
	template?: string;
	/** Whether to wrap the `{children}` of `template` in `<body>`. */
	wraps?: boolean;
	/** The Layouts whose `<body>` becomes a fragment. */
	unwrap: string[];
};

type Context = { j: JSCodeshift; root: Collection; source: string; pos: Offsets; edits: Edit[] };

const ROUTER_SOURCE = /^@ecopages\/react-router(?:\/|$)/;

export default function transformer(file: FileInfo, api: API): string | null {
	if (!/EcoPropsScript|pageModuleUrl|<body[\s/>]|<html[\s>]/.test(file.source)) return null;
	const { j } = api;
	const target = path.resolve(file.path);
	const plan = process.env[PLAN_ENV] ? (JSON.parse(process.env[PLAN_ENV]) as DocumentPlan) : undefined;
	const isTemplate = plan?.template === target;

	const { source, hadScript } = removePropsScript(j, target, file.source, isTemplate);
	let result = source;
	if (isTemplate && plan.wraps) result = wrapChildren(j, target, source);
	else if (plan?.unwrap.includes(target)) result = unwrapBody(j, target, source);
	else if (!plan && /<(?:body|html)[\s/>]/.test(source)) {
		api.report(
			'<body> was not looked at, since that needs the whole app. Run npx @ecopages/codemod migrate-react-html-template from the project root.',
		);
	}

	if (hadScript || isTemplate) {
		for (const name of ['EcoPropsScript', 'pageModuleUrl']) {
			if (new RegExp(`\\b${name}\\b`).test(result)) {
				api.report(
					`${name} is gone, and this file still names it. Remove it by hand: Ecopages writes the page data itself.`,
				);
			}
		}
	}
	return result === file.source ? null : result;
}

/** Parses a `.ts` file as TypeScript without JSX, where `<T>value` is a cast, and any other file with JSX. */
export function parseFile(j: JSCodeshift, file: string, source: string): Collection {
	return j.withParser(/\.[cm]?ts$/.test(file) ? 'ts' : 'tsx')(source, parseOptions());
}

function createContext(j: JSCodeshift, file: string, source: string): Context {
	return { j, root: parseFile(j, file, source), source, pos: offsetsOf(source), edits: [] };
}

function tagName(element: JSXElement): string | undefined {
	const { name } = element.openingElement;
	return name.type === 'JSXIdentifier' ? name.name : undefined;
}

export function findElements(root: Collection, name: string): JSXElement[] {
	const elements: JSXElement[] = [];
	walk(root.get().node as NodeLike, new Set(), (node) => {
		if (node.type === 'JSXElement' && tagName(node as unknown as JSXElement) === name) {
			elements.push(node as unknown as JSXElement);
		}
	});
	return elements;
}

/** The `{children}` to wrap in `<body>`, when `<html>` holds nothing but a head before it. */
export function findBodyPlace(root: Collection): NodeLike | undefined {
	const documents = findElements(root, 'html');
	if (documents.length !== 1) return undefined;
	const content = ((documents[0].children ?? []) as unknown as NodeLike[]).filter(
		(child) =>
			!(child.type === 'JSXText' && String(child.value).trim() === '') &&
			!(child.type === 'JSXExpressionContainer' && (child.expression as NodeLike).type === 'JSXEmptyExpression'),
	);
	const children = content.pop();
	const isHead = (child: NodeLike) =>
		child.type === 'JSXElement' &&
		/^(?:head|(?:[A-Z]\w*)?Head)$/.test(tagName(child as unknown as JSXElement) ?? '');
	return children && rendersChildren(children) && content.every(isHead) ? children : undefined;
}

/** Whether a node is `{children}` or `{props.children}`, with or without a type assertion. */
export function rendersChildren(node: NodeLike): boolean {
	let expression = node.type === 'JSXExpressionContainer' ? (node.expression as NodeLike) : undefined;
	while (expression?.type === 'TSAsExpression' || expression?.type === 'TSNonNullExpression') {
		expression = expression.expression as NodeLike;
	}
	if (expression?.type === 'MemberExpression' && !expression.computed) expression = expression.property as NodeLike;
	return expression?.type === 'Identifier' && expression.name === 'children';
}

function wrapChildren(j: JSCodeshift, file: string, source: string): string {
	const { root, pos } = createContext(j, file, source);
	const children = findBodyPlace(root);
	if (!children) return source;
	const start = pos.start(children);
	const end = pos.end(children);
	return applyEdits(source, [{ start, end, text: `<body>${source.slice(start, end)}</body>` }]);
}

function unwrapBody(j: JSCodeshift, file: string, source: string): string {
	const { root, pos } = createContext(j, file, source);
	const edits = findElements(root, 'body').flatMap(({ openingElement, closingElement }) => {
		const opening = openingElement as unknown as NodeLike;
		const closing = closingElement as unknown as NodeLike | null;
		return [
			{ start: pos.start(opening), end: pos.end(opening), text: closing ? '<>' : '<></>' },
			...(closing ? [{ start: pos.start(closing), end: pos.end(closing), text: '</>' }] : []),
		];
	});
	return applyEdits(source, edits);
}

/**
 * Removes `EcoPropsScript`, its import and the props only it read.
 *
 * @param isTemplate - Whether to take out an unread `pageModuleUrl` also where no script reads it.
 */
export function removePropsScript(
	j: JSCodeshift,
	file: string,
	source: string,
	isTemplate: boolean,
): { source: string; hadScript: boolean } {
	if (!/EcoPropsScript|pageModuleUrl/.test(source)) return { source, hadScript: false };
	const context = createContext(j, file, source);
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

	if (isTemplate) {
		walk(root.get().node as NodeLike, removed, (node) => {
			if (readPropsPattern(node)) functions.add(node);
		});
	}
	for (const node of functions) removeUnreadProps(context, node, removed);
	return { source: applyEdits(source, edits), hadScript: specifiers.length > 0 };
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
	context.edits.push({ start: context.pos.end(before), end, text: '' });
}

/** Removes the items that match from a comma-separated list, each run of them with the comma that joins it. */
function removeFromList(
	{ edits, pos, source }: Context,
	items: NodeLike[],
	matches: (item: NodeLike) => boolean,
	list: NodeLike,
): void {
	const drops = items.map(matches);
	if (!drops.includes(true)) return;
	if (!drops.includes(false)) {
		const end = pos.end(items[items.length - 1]);
		const comma = source.slice(end, pos.end(list)).match(/^\s*,/)?.[0].length ?? 0;
		edits.push({ start: pos.start(items[0]), end: end + comma, text: '' });
		return;
	}
	for (let index = 0; index < items.length; index++) {
		if (!drops[index]) continue;
		const first = index;
		while (drops[index + 1]) index++;
		const next = items[index + 1];
		edits.push(
			next
				? { start: pos.start(items[first]), end: pos.start(next), text: '' }
				: { start: pos.end(items[first - 1]), end: pos.end(items[index]), text: '' },
		);
	}
}

/** Visits the nodes under `node`, without those in `skipped`, member names and the keys of plain properties. */
export function walk(node: NodeLike, skipped: Set<unknown>, visit: (node: NodeLike) => void): void {
	if (skipped.has(node)) return;
	visit(node);
	for (const [name, value] of Object.entries(node)) {
		if (/^(?:loc|original|comments|leadingComments|trailingComments|innerComments|tokens|extra)$/.test(name))
			continue;
		if ((name === 'property' || name === 'key') && !node.computed && node.type !== 'JSXMemberExpression') continue;
		for (const child of Array.isArray(value) ? value : [value]) {
			if (isNode(child)) walk(child, skipped, visit);
		}
	}
}

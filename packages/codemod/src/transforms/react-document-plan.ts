/**
 * Decides, for a whole app, whether `migrate-react-html-template` can move `<body>` to the Html template.
 *
 * @remarks
 * jscodeshift hands a transform one file at a time, in parallel workers and in no order, while the two halves of the
 * move live in different files. Each worker therefore reads the app from disk. Every fact the plan rests on is the
 * same before and after a file is migrated (a file counts as movable or already moved), and jscodeshift replaces a
 * file atomically, so all workers reach one verdict however far the others are.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Collection, JSCodeshift, JSXElement } from 'jscodeshift';
import { isNode, keyName, lineOf, parseOptions, stringValue, type NodeLike } from './source-edits.ts';

/** Names the variable that holds the paths of a run as a JSON array, which the CLI sets. */
export const PATHS_ENV = 'ECOPAGES_CODEMOD_PATHS';

export type DocumentPlan = {
	htmlTemplate?: string;
	/** Why no file of the app can be changed, when one cannot. */
	blocker?: string;
};

type ReactConfig = { hydrates: boolean | 'unknown'; onlyReact: boolean; srcDir: string; includesDir: string };

const CONFIG_FILES = ['eco.config.ts', 'eco.config.mts', 'eco.config.js', 'eco.config.mjs'];
const CODE_FILE = /\.[jt]sx?$/;
const FOREIGN_FILE = /\.(?:kita|lit|eco|jsx|solid|ghtml|radiant|vue)\.[jt]sx?$/;
const FOREIGN_SOURCE = /^(?:@kitajs\/|@ecopages\/(?:jsx|kitajs|lit|radiant|solid)|lit$|lit\/|solid-js|preact)/;

export function parse(j: JSCodeshift, source: string): Collection {
	return j(source, parseOptions());
}

export function tagName(element: JSXElement): string | undefined {
	const { name } = element.openingElement;
	return name.type === 'JSXIdentifier' ? name.name : undefined;
}

export function findElements(root: Collection, j: JSCodeshift, name: string): JSXElement[] {
	return root
		.find(j.JSXElement)
		.nodes()
		.filter((element) => tagName(element) === name);
}

/** The nearest folder above `file` that holds an Ecopages config, with that config. */
export function findAppConfig(file: string): string | undefined {
	for (let dir = path.dirname(path.resolve(file)); ; dir = path.dirname(dir)) {
		const config = CONFIG_FILES.map((name) => path.join(dir, name)).find((candidate) => existsSync(candidate));
		if (config) return config;
		if (dir === path.dirname(dir)) return undefined;
	}
}

/** Reads whether React Pages hydrate, and where the app keeps its sources, as far as the config spells it out. */
export function readReactConfig(j: JSCodeshift, configFile: string): ReactConfig {
	const root = parse(j, readFileSync(configFile, 'utf-8'));
	const appDir = path.dirname(configFile);
	const locals = new Set<string>();
	root.find(j.ImportDeclaration, { source: { value: '@ecopages/react' } }).forEach(({ node }) => {
		for (const specifier of node.specifiers ?? []) {
			if (specifier.type === 'ImportSpecifier' && specifier.imported.name === 'reactPlugin') {
				locals.add(String(specifier.local?.name ?? 'reactPlugin'));
			}
		}
	});
	const isPlugin = (node: unknown): node is NodeLike & { arguments: NodeLike[] } =>
		isNode(node) &&
		node.type === 'CallExpression' &&
		isNode(node.callee) &&
		node.callee.type === 'Identifier' &&
		locals.has(String(node.callee.name));
	const hydration = root
		.find(j.CallExpression)
		.nodes()
		.filter((node) => isPlugin(node))
		.map((node) => readsHydration((node as unknown as { arguments: NodeLike[] }).arguments[0]));
	const properties = root.find(j.ObjectProperty).nodes() as unknown as NodeLike[];
	const readDir = (name: string, fallback: string) => {
		const property = properties.find((candidate) => keyName(candidate) === name);
		return property ? stringValue(property.value) : fallback;
	};
	const srcDir = readDir('srcDir', 'src');
	const includesDir = readDir('includesDir', 'includes');
	const integrations = properties.find((property) => keyName(property) === 'integrations')?.value;
	const elements = isNode(integrations) && integrations.type === 'ArrayExpression' ? integrations.elements : [];
	const readable = srcDir !== undefined && includesDir !== undefined;
	return {
		hydrates:
			hydration.includes(true) && readable
				? true
				: hydration.every((value) => value === false)
					? false
					: 'unknown',
		onlyReact: Array.isArray(elements) && elements.length === 1 && isPlugin(elements[0]),
		srcDir: path.resolve(appDir, srcDir ?? 'src'),
		includesDir: path.resolve(appDir, srcDir ?? 'src', includesDir ?? 'includes'),
	};
}

function readsHydration(options: NodeLike | undefined): boolean | 'unknown' {
	if (!options) return false;
	if (options.type !== 'ObjectExpression') return 'unknown';
	let hydrates: boolean | 'unknown' = false;
	for (const property of options.properties as NodeLike[]) {
		const name = keyName(property);
		if (property.type !== 'ObjectProperty' || !name) {
			hydrates = 'unknown';
			continue;
		}
		const value = property.value as NodeLike;
		if (name === 'router' && value.type === 'CallExpression') return true;
		if (name === 'explicitGraph' && value.type === 'BooleanLiteral') {
			if (value.value === true) return true;
		} else if (name === 'router' || name === 'explicitGraph') {
			hydrates = 'unknown';
		}
	}
	return hydrates;
}

/** Whether `source` is clearly a React file: by its name, its JSX pragma, its imports, or an app with only React. */
export function isReactFile(j: JSCodeshift, file: string, source: string, onlyReact: boolean): boolean {
	if (/\.react\.[jt]sx?$/.test(file)) return true;
	if (FOREIGN_FILE.test(file)) return false;
	const pragma = source.match(/@jsxImportSource\s+(\S+)/)?.[1];
	if (pragma) return pragma === 'react';
	const sources = parse(j, source)
		.find(j.ImportDeclaration)
		.nodes()
		.map((node) => String(node.source.value));
	if (sources.some((name) => /^react(?:$|\/)/.test(name))) return true;
	return onlyReact && !sources.some((name) => FOREIGN_SOURCE.test(name));
}

/** The `{children}` to wrap in `<body>`, or why the Html template cannot be changed; `undefined` when it has one. */
export function findBodyPlace(
	j: JSCodeshift,
	root: Collection,
): { children: NodeLike } | { blocker: string } | undefined {
	if (findElements(root, j, 'body').length > 0) return undefined;
	const documents = findElements(root, j, 'html');
	if (documents.length !== 1) return { blocker: 'it does not render exactly one <html>' };
	const content = ((documents[0].children ?? []) as unknown as NodeLike[]).filter(
		(child) =>
			!(child.type === 'JSXText' && String(child.value).trim() === '') &&
			!(child.type === 'JSXExpressionContainer' && (child.expression as NodeLike).type === 'JSXEmptyExpression'),
	);
	const children = content.pop();
	const isHead = (child: NodeLike) =>
		child.type === 'JSXElement' &&
		/^(?:head|(?:[A-Z]\w*)?Head|EcoPropsScript)$/.test(tagName(child as unknown as JSXElement) ?? '');
	if (!children || !rendersChildren(children) || !content.every(isHead)) {
		return { blocker: 'its <html> holds more than a head and {children}' };
	}
	return { children };
}

function rendersChildren(node: NodeLike): boolean {
	let expression = node.type === 'JSXExpressionContainer' ? (node.expression as NodeLike) : undefined;
	while (expression?.type === 'TSAsExpression' || expression?.type === 'TSNonNullExpression') {
		expression = expression.expression as NodeLike;
	}
	if (expression?.type === 'MemberExpression' && !expression.computed) expression = expression.property as NodeLike;
	return expression?.type === 'Identifier' && expression.name === 'children';
}

/** Why the `<body>` of a Layout cannot become a fragment, or `undefined` when it can. */
export function findBodyBlocker(bodies: JSXElement[]): string | undefined {
	const body = bodies.find((element) => (element.openingElement.attributes ?? []).length > 0);
	return body && `its <body> on line ${lineOf(body)} has attributes, which have to move by hand`;
}

/** The files under `dir`, without the folders of installed or built code. */
function listFiles(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const file = path.join(dir, entry.name);
		if (entry.isDirectory()) return /^(?:node_modules|dist|\..*)$/.test(entry.name) ? [] : listFiles(file);
		return entry.isFile() ? [file] : [];
	});
}

/** The Layout, by its name in this file, that a package outside the app provides. */
function findPackageLayout(source: string): string | undefined {
	for (const [, name] of source.matchAll(/\blayout\s*[:=]\s*(?:\[\s*)?(?:\{\s*component\s*:\s*)?([A-Z]\w*)/g)) {
		const from = source.match(new RegExp(`import\\b[^;'"]*\\b${name}\\b[^;'"]*\\bfrom\\s*['"]([^'"]+)['"]`))?.[1];
		if (from && !/^(?:\.|[@~#]?\/)/.test(from)) return from;
	}
	return undefined;
}

/** Whether `source` writes `<body>` in a form other than JSX, such as a tagged template or `createElement`. */
function writesBodyOutsideJsx(j: JSCodeshift, root: Collection): boolean {
	return (
		root.find(j.TemplateElement).some(({ node }) => /<body[\s>]/i.test(node.value.raw)) ||
		root
			.find(j.CallExpression)
			.nodes()
			.some(
				(node) =>
					stringValue(node.arguments[0]) === 'body' &&
					/(?:createElement|jsxs?|h)$/.test(calleeName(node.callee)),
			)
	);
}

function calleeName(callee: unknown): string {
	if (!isNode(callee)) return '';
	return callee.type === 'MemberExpression' ? calleeName(callee.property) : String(callee.name ?? '');
}

const plans = new Map<string, DocumentPlan | undefined>();

/** The plan for the app of `configFile`, read once per worker; `undefined` when no React Page of it hydrates. */
export function planDocument(j: JSCodeshift, configFile: string): DocumentPlan | undefined {
	if (!plans.has(configFile)) plans.set(configFile, createPlan(j, configFile));
	return plans.get(configFile);
}

function createPlan(j: JSCodeshift, configFile: string): DocumentPlan | undefined {
	const config = readReactConfig(j, configFile);
	if (config.hydrates === false) return undefined;
	const name = (file: string) => path.relative(path.dirname(configFile), file).replaceAll('\\', '/');
	const files = listFiles(config.srcDir);
	const templates = files.filter(
		(file) => path.dirname(file) === config.includesDir && /^html(?:\.\w+)*\.[jt]sx?$/.test(path.basename(file)),
	);
	const plan: DocumentPlan = { htmlTemplate: templates.length === 1 ? templates[0] : undefined };
	if (config.hydrates === 'unknown') {
		return { ...plan, blocker: `${name(configFile)} does not say in plain values whether React Pages hydrate` };
	}
	if (!plan.htmlTemplate) return { ...plan, blocker: `${name(config.includesDir)} has no single html.* template` };

	try {
		const source = readFileSync(plan.htmlTemplate, 'utf-8');
		const template = parse(j, source);
		const place = findBodyPlace(j, template);
		if (!place || writesBodyOutsideJsx(j, template)) {
			return plan;
		}
		if ('blocker' in place) return { ...plan, blocker: `${name(plan.htmlTemplate)}: ${place.blocker}` };
		if (!isReactFile(j, plan.htmlTemplate, source, config.onlyReact)) {
			return { ...plan, blocker: `${name(plan.htmlTemplate)} is not clearly a React file` };
		}
		const others = files.filter((file) => file !== plan.htmlTemplate);
		const changed = [plan.htmlTemplate];
		for (const file of others) {
			const blocker = findFileBlocker(j, file, config.onlyReact, changed);
			if (blocker) return { ...plan, blocker: `${name(file)}: ${blocker}` };
		}
		const missed = changed.find((file) => !isInRun(file));
		if (missed) return { ...plan, blocker: `${name(missed)} is not in the paths of this run` };
	} catch (error) {
		return { ...plan, blocker: `a file cannot be parsed (${error instanceof Error ? error.message : error})` };
	}
	return plan;
}

/** Why `file` keeps `<body>` from moving to the Html template. Adds a file that will change to `changed`. */
function findFileBlocker(j: JSCodeshift, file: string, onlyReact: boolean, changed: string[]): string | undefined {
	if (/\.mdx?$/.test(file)) {
		const source = readFileSync(file, 'utf-8')
			.replace(/^(`{3,}|~{3,})[\s\S]*?^\1/gm, '')
			.replace(/`[^`\n]*`/g, '');
		if (file.endsWith('.mdx') && /<body[\s>]/.test(source)) return 'it renders <body>';
		return describePackageLayout(source);
	}
	if (!CODE_FILE.test(file)) return undefined;
	const source = readFileSync(file, 'utf-8');
	const layout = describePackageLayout(source);
	if (layout || !/\bbody\b/.test(source)) return layout;
	const root = parse(j, source);
	const isWholeDocument = findElements(root, j, 'html').length > 0;
	const bodies = findElements(root, j, 'body');
	if (isWholeDocument) return undefined;
	if (writesBodyOutsideJsx(j, root)) return 'it writes <body> without JSX';
	if (bodies.length === 0) return undefined;
	if (!isReactFile(j, file, source, onlyReact)) return 'it renders <body> and is not clearly a React file';
	changed.push(file);
	return findBodyBlocker(bodies);
}

function describePackageLayout(source: string): string | undefined {
	const layout = findPackageLayout(source);
	return layout && `it uses a Layout of ${layout}, which may render <body>`;
}

function isInRun(file: string): boolean {
	const paths = JSON.parse(process.env[PATHS_ENV] ?? '[]') as string[];
	return paths.some((candidate) => {
		const relative = path.relative(path.resolve(candidate), file);
		return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
	});
}

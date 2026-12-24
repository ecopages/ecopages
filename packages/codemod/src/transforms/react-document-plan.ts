/**
 * Decides, before `migrate-react-html-template` runs, which files of an app move `<body>` to the Html template.
 *
 * @remarks
 * The two halves of the move live in different files, and jscodeshift hands them to parallel workers. The CLI
 * therefore reads the app once, before any worker starts, and passes the finished plan on. The move is all or nothing:
 * any shape this file does not know blocks it with a reason, since a Page with no `<body>` or with two is worse than
 * one manual step.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import jscodeshift, { type Collection } from 'jscodeshift';
import {
	findBodyPlace,
	findElements,
	parseFile,
	removePropsScript,
	rendersChildren,
	walk,
	type DocumentPlan,
} from './migrate-react-html-template.ts';
import { isNode, keyName, stringValue, type NodeLike } from './source-edits.ts';

type SourceFile = { file: string; root: Collection; source: string };
type ReactConfig = { hydrates: boolean | undefined; onlyReact: boolean; srcDir: string; includesDir: string };

const j = jscodeshift;
const CONFIG_FILES = ['eco.config.ts', 'eco.config.mts', 'eco.config.js', 'eco.config.mjs'];
const RELEVANT = /\blayouts?\b|\bcomponent\b|\bbody\b|<html|Layout\b|Shell\b/;
const FOREIGN_FILE = /\.(?:kita|lit|eco|jsx|solid|ghtml|radiant|vue)\.[jt]sx?$/;
const FOREIGN_SOURCE = /^(?:@kitajs\/|@ecopages\/(?:jsx|kitajs|lit|radiant|solid)|lit$|lit\/|solid-js|preact)/;

/** What the plan reads, and the reasons it finds to leave `<body>` alone. */
type App = ReactConfig & { files: string[]; sources: SourceFile[]; block: (reason: string, file?: string) => void };

/**
 * Plans the move for the app in `appDir`, for a run that visits every file under `paths`.
 *
 * @returns The files to change, and `note`, what to print when `<body>` has to move by hand.
 */
export function planDocument(appDir: string, paths: readonly string[]): DocumentPlan & { note?: string } {
	const name = (file: string) => path.relative(appDir, file).replaceAll('\\', '/');
	const reasons: string[] = [];
	const block = (reason: string, file?: string) => void reasons.push(file ? `${name(file)}: ${reason}` : reason);
	const configFile = CONFIG_FILES.map((config) => path.join(appDir, config)).find((file) => existsSync(file));
	const config = readReactConfig(appDir, configFile);
	if (config.hydrates === false) return { unwrap: [] };
	if (!config.hydrates) block(...describeUnknownHydration(configFile));

	const files = listFiles(config.srcDir);
	const app: App = { ...config, files, sources: readSources(files, block), block };
	const template = findTemplate(app);
	if (!template) block('it has no single html.* template that can be read', config.includesDir);
	const wraps = !template || !rendersBody(template);
	if (template) blockTemplate(app, template, wraps);
	const unwrap = findLayoutsWithBody(app, template, wraps);

	const changed = template && wraps ? [template.file, ...unwrap] : unwrap;
	if (template && changed.length === 0) return { template: template.file, unwrap };
	for (const file of changed.filter((candidate) => !isInPaths(candidate, paths))) {
		block('it is not in the paths of this run, or an option can leave it out', file);
	}
	if (reasons.length === 0) return { template: template?.file, wraps, unwrap };
	return {
		template: template?.file,
		unwrap: [],
		note: describeManualSteps(reasons, unwrap.map(name), template && name(template.file)),
	};
}

function describeUnknownHydration(configFile: string | undefined): [reason: string, file?: string] {
	if (!configFile) return ['there is no eco.config file in this folder, so run it from the project root'];
	return [
		'it does not show whether React Pages hydrate, by a reactPlugin call with a router or explicitGraph',
		configFile,
	];
}

function describeManualSteps(reasons: string[], layouts: string[], template = 'the Html template'): string {
	return [
		'NOTE: <body> was not moved to the Html template',
		'',
		...reasons.map((reason) => `  - ${reason}`),
		'',
		'If a React Page of this app hydrates, do it by hand, so that each page has exactly one <body>:',
		`  1. Render <body>{children}</body> in ${template}, if it does not yet.`,
		`  2. Take <html> and <body> out of every Layout${layouts.length ? ` (${layouts.join(', ')})` : ''}: return a fragment, and move the attributes of its <body> to the new one or to an element inside the Layout.`,
	].join('\n');
}

function readSources(files: string[], block: App['block']): SourceFile[] {
	return files.flatMap((file) => {
		try {
			return readSource(file);
		} catch (error) {
			block(`it cannot be parsed (${error instanceof Error ? error.message : error})`, file);
			return [];
		}
	});
}

function findTemplate({ files, sources, includesDir }: App): SourceFile | undefined {
	const templates = files.filter(
		(file) => path.dirname(file) === includesDir && /^html(?:\.\w+)*\.[jt]sx?$/.test(path.basename(file)),
	);
	return templates.length === 1 ? sources.find(({ file }) => file === templates[0]) : undefined;
}

/** The files that render `<body>` around a Page, or that are a Layout and render `<html>`. */
function findLayoutsWithBody(app: App, template: SourceFile | undefined, wraps: boolean): string[] {
	const layouts = findLayouts(app, wraps);
	const found: string[] = [];
	for (const source of app.sources) {
		if (source === template) continue;
		const isDocument = findElements(source.root, 'html').length > 0;
		if (isDocument ? !layouts.has(source.file) : !rendersBody(source)) continue;
		found.push(source.file);
		const isLayout =
			layouts.has(source.file) || /(?:layout|shell)$/i.test(path.basename(source.file).split('.')[0]);
		const blocker = findLayoutBlocker(source, isDocument, isLayout, app.onlyReact);
		if (blocker) app.block(blocker, source.file);
	}
	return found;
}

/** Reads whether React Pages hydrate, `undefined` when the config does not show it, and where the sources are. */
function readReactConfig(appDir: string, configFile: string | undefined): ReactConfig {
	const nodes: NodeLike[] = [];
	const locals = new Set<string>();
	if (configFile) {
		const root = parseFile(j, configFile, readFileSync(configFile, 'utf-8'));
		walk(root.get().node as NodeLike, new Set(), (node) => nodes.push(node));
		for (const { from, imported, local } of readImports(root)) {
			if (from === '@ecopages/react' && imported === 'reactPlugin') locals.add(local);
		}
	}
	const isPlugin = (node: unknown) =>
		isNode(node) && node.type === 'CallExpression' && locals.has(calleeName(node.callee));
	const hydration = nodes.filter(isPlugin).map((node) => readHydration((node.arguments as NodeLike[])[0]));
	const option = (name: string) =>
		nodes.find((node) => node.type === 'ObjectProperty' && keyName(node) === name)?.value as NodeLike | undefined;
	const folder = (name: string, fallback: string) => (option(name) ? stringValue(option(name)) : fallback);
	const srcDir = folder('srcDir', 'src');
	const includesDir = folder('includesDir', 'includes');
	const integrations = option('integrations')?.elements;
	const source = path.resolve(appDir, srcDir ?? 'src');
	return {
		hydrates: srcDir && includesDir && hydration.length === 1 ? hydration[0] : undefined,
		onlyReact: Array.isArray(integrations) && integrations.length === 1 && isPlugin(integrations[0]),
		srcDir: source,
		includesDir: path.resolve(source, includesDir ?? 'includes'),
	};
}

function readHydration(options: NodeLike | undefined): boolean | undefined {
	if (!options) return false;
	if (options.type !== 'ObjectExpression') return undefined;
	const properties = options.properties as NodeLike[];
	const value = (name: string) =>
		properties.find((property) => keyName(property) === name)?.value as NodeLike | undefined;
	const router = value('router');
	const graph = value('explicitGraph');
	if (router?.type === 'CallExpression' || graph?.value === true) return true;
	const isPlain = properties.every((property) => property.type === 'ObjectProperty' && keyName(property));
	return isPlain && !router && (!graph || graph.value === false) ? false : undefined;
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

/** Parses a file that may hold a Layout, as it is once `EcoPropsScript` is gone. Of MDX it reads the module code. */
function readSource(file: string): SourceFile[] {
	const isMdx = file.endsWith('.mdx');
	if (!isMdx && (!/\.[cm]?[jt]sx?$/.test(file) || file.includes('.d.'))) return [];
	const text = readFileSync(file, 'utf-8');
	if (!RELEVANT.test(text)) return [];
	if (!isMdx) {
		const { source } = removePropsScript(j, file, text, false);
		return [{ file, source, root: parseFile(j, file, source) }];
	}
	const source = text.replace(/^(`{3,}|~{3,})[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');
	const code = source
		.split(/\n\s*\n/)
		.filter((block) => /^(?:import|export)\b/.test(block.trimStart()))
		.join('\n');
	return [{ file, source, root: parseFile(j, 'module.tsx', code) }];
}

/** Whether a file is clearly React: by its name, its JSX pragma, its imports, or an app with only React. */
function isReactFile({ file, root, source }: SourceFile, onlyReact: boolean): boolean {
	if (/\.react\.[jt]sx?$/.test(file)) return true;
	if (FOREIGN_FILE.test(file)) return false;
	const pragma = source.match(/@jsxImportSource\s+(\S+)/)?.[1];
	if (pragma) return pragma === 'react';
	const from = root
		.find(j.ImportDeclaration)
		.nodes()
		.map((node) => String(node.source.value));
	if (from.some((name) => /^react(?:$|\/)/.test(name))) return true;
	return onlyReact && !from.some((name) => FOREIGN_SOURCE.test(name));
}

function rendersBody(source: SourceFile): boolean {
	if (findElements(source.root, 'body').length > 0 || writesBodyOutsideJsx(source.root)) return true;
	return source.file.endsWith('.mdx') && /<body[\s/>]/.test(source.source);
}

/** Whether code writes `<body>` in a form other than JSX: a tagged template or a call that creates the element. */
function writesBodyOutsideJsx(root: Collection): boolean {
	return (
		root.find(j.TemplateElement).some(({ node }) => /<body[\s>]/i.test(node.value.raw)) ||
		root
			.find(j.CallExpression)
			.some(
				({ node }) =>
					stringValue(node.arguments[0]) === 'body' &&
					/^(?:createElement|jsxs?|h)$/.test(calleeName(node.callee)),
			)
	);
}

function calleeName(callee: unknown): string {
	if (!isNode(callee)) return '';
	return callee.type === 'MemberExpression' ? calleeName(callee.property) : String(callee.name ?? '');
}

function blockTemplate({ onlyReact, block }: App, { file, root, source }: SourceFile, wraps: boolean): void {
	if (wraps) {
		if (!isReactFile({ file, root, source }, onlyReact)) block('it is not clearly a React file', file);
		else if (!findBodyPlace(root)) block('its <html> holds more than a head and {children}', file);
		return;
	}
	const bodies = findElements(root, 'body');
	let holdsChildren = bodies.length === 0;
	for (const body of bodies) {
		walk(body as unknown as NodeLike, new Set(), (node) => (holdsChildren ||= rendersChildren(node)));
	}
	if (!holdsChildren) block('its <body> does not hold {children}', file);
}

function findLayoutBlocker(
	source: SourceFile,
	isDocument: boolean,
	isLayout: boolean,
	onlyReact: boolean,
): string | undefined {
	if (isDocument) return 'it is a Layout and renders <html>';
	if (source.file.endsWith('.mdx')) return 'it renders <body>';
	if (writesBodyOutsideJsx(source.root)) return 'it writes <body> without JSX';
	if (!isReactFile(source, onlyReact)) return 'it renders <body> and is not clearly a React file';
	if (!isLayout) return 'it renders <body> and is not clearly a Layout';
	const hasAttributes = findElements(source.root, 'body').some(
		({ openingElement }) => (openingElement.attributes ?? []).length > 0,
	);
	return hasAttributes ? 'its <body> has attributes, which may belong there or on the new <body>' : undefined;
}

type Import = { from: string; imported: string; local: string; isPassedOn: boolean };

/** What a module imports, or passes on with `export ... from`, as values. */
function readImports(root: Collection): Import[] {
	const imports: Import[] = [];
	const nameOf = (node: unknown) => (isNode(node) ? String(node.name ?? node.value ?? '') : '');
	for (const statement of (root.get().node.program as { body: NodeLike[] }).body) {
		const from = stringValue(statement.source);
		if (from === undefined || statement.importKind === 'type' || statement.exportKind === 'type') continue;
		const isPassedOn = statement.type !== 'ImportDeclaration';
		if (statement.type === 'ExportAllDeclaration') imports.push({ from, imported: '*', local: '*', isPassedOn });
		for (const specifier of (statement.specifiers ?? []) as NodeLike[]) {
			if (specifier.importKind === 'type') continue;
			const local = nameOf(specifier.local);
			imports.push({ from, imported: nameOf(specifier.imported) || local, local, isPassedOn });
		}
	}
	return imports;
}

/**
 * The files that hold a Layout or a Page: those with `eco.layout()` or `eco.page()`, and those a `layout` option
 * reaches, also through a file that passes the Layout on.
 *
 * @remarks
 * When the Html template still needs `<body>`, a Layout from outside the sources blocks the move, since its own
 * `<body>` cannot be seen.
 */
function findLayouts({ sources, files, srcDir, block }: App, wraps: boolean): Set<string> {
	const byFile = new Map(sources.map((source) => [source.file, source]));
	const layouts = new Set(
		sources.filter(({ source }) => /\beco\s*\.\s*(?:layout|page)\b/.test(source)).map(({ file }) => file),
	);
	const follow = (source: SourceFile, entries: Import[]) => {
		for (const { from } of entries) {
			const target = resolveImport(source.file, from, srcDir, files);
			if (target) layouts.add(target);
			else if (wraps) block(`it uses a Layout of ${from}, which may render <body>`, source.file);
		}
	};
	for (const source of sources) {
		const used = readLayoutOptions(source.root);
		follow(
			source,
			readImports(source.root).filter(({ local }) => used.has(local)),
		);
	}
	for (const file of layouts) {
		const source = byFile.get(file);
		if (source)
			follow(
				source,
				readImports(source.root).filter(
					({ isPassedOn, imported }) => isPassedOn || /(?:Layout|Shell)$/.test(imported),
				),
			);
	}
	return layouts;
}

/** The names a file reads in a `layout` or `component` option, except in the `props` of a Layout. */
function readLayoutOptions(root: Collection): Set<string> {
	const names = new Set<string>();
	const program = root.get().node as NodeLike;
	const props = new Set<unknown>();
	walk(program, new Set(), (node) => {
		if (node.type === 'ObjectProperty' && keyName(node) === 'props') props.add(node);
	});
	walk(program, new Set(), (node) => {
		const isOption = node.type === 'ObjectProperty' && /^(?:layout|component)$/.test(keyName(node) ?? '');
		const isExport = node.type === 'VariableDeclarator' && isNode(node.id) && node.id.name === 'layout';
		if (!isOption && !isExport) return;
		walk((isOption ? node.value : (node.init ?? node.id)) as NodeLike, props, (child) => {
			if (child.type === 'Identifier') names.add(String(child.name));
		});
	});
	return names;
}

/** The source file a relative or `@/` import names, or `undefined` when it is not one of the sources. */
function resolveImport(file: string, from: string, srcDir: string, files: string[]): string | undefined {
	const target = from.startsWith('.')
		? path.resolve(path.dirname(file), from)
		: /^[@~]\//.test(from)
			? path.join(srcDir, from.slice(2))
			: undefined;
	if (!target) return undefined;
	const base = target.replace(/\.[cm]?[jt]sx?$/, '');
	return files.find((candidate) =>
		[base, path.join(base, 'index')].some((stem) => candidate === target || candidate.startsWith(`${stem}.`)),
	);
}

function isInPaths(file: string, paths: readonly string[]): boolean {
	return paths.some((candidate) => {
		const relative = path.relative(path.resolve(candidate), file);
		return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
	});
}

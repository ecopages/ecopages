/**
 * The images `ecopages:images` exported, by the names it gave them.
 *
 * @remarks
 * The names came from the file names in the `sourceDir` of `imageProcessorPlugin()`, so a transform finds the app's
 * config, reads that folder from it, and names the files by the same rule.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { JSCodeshift } from 'jscodeshift';
import { isNode, keyName, stringValue, type NodeLike } from './source-edits.ts';

/** The folder the image Processor read when its options named none. */
const DEFAULT_SOURCE_DIR = 'src/public/assets/images';

const APP_CONFIG_FILE = /^eco\.config\.[cm]?[jt]s$/;
const CONFIG_FILE = /\.[cm]?[jt]s$/;
const IMAGE_FILE = /\.(?:avif|gif|jpe?g|png|tiff|webp)$/i;

/** What an old name leads to: one file, or the reason why it leads to none. */
export type ImageLookup = { file: string } | { problem: string };

export type ImageCatalog = { lookup: (name: string) => ImageLookup; has: (name: string) => boolean };

/**
 * The name `ecopages:images` gave a file.
 *
 * @remarks
 * This is the rule of the removed image Processor: a letter after a digit or a separator is a capital, and every other
 * letter is lower case, so `ezi-76GU53nk.jpg` was `ezi76Gu53NkJpg`.
 */
export function oldImageName(fileName: string): string {
	let name = '';
	let isCapital = false;
	for (const character of fileName) {
		if (/[0-9]/.test(character)) {
			name += character;
			isCapital = true;
		} else if (/[a-zA-Z]/.test(character)) {
			name += isCapital ? character.toUpperCase() : character.toLowerCase();
			isCapital = false;
		} else {
			isCapital = true;
		}
	}
	return name;
}

/** The folder of the nearest `eco.config` file above `file`. */
export function findAppRoot(file: string): string | undefined {
	for (let directory = path.dirname(path.resolve(file)); ; directory = path.dirname(directory)) {
		if (existsSync(directory) && readdirSync(directory).some((name) => APP_CONFIG_FILE.test(name))) return directory;
		if (path.dirname(directory) === directory) return undefined;
	}
}

/** The files at the root of an app that call `imageProcessorPlugin()`. */
export function findImageConfigFiles(appRoot: string): string[] {
	return readdirSync(appRoot, { withFileTypes: true })
		.filter((entry) => entry.isFile() && CONFIG_FILE.test(entry.name) && !entry.name.endsWith('.d.ts'))
		.map((entry) => path.join(appRoot, entry.name))
		.filter((file) => readFileSync(file, 'utf-8').includes('imageProcessorPlugin('));
}

/** The value of an object literal's property. */
export function propertyValue(object: unknown, name: string): NodeLike | undefined {
	if (!isNode(object) || object.type !== 'ObjectExpression') return undefined;
	const property = (object.properties as NodeLike[]).find((candidate) => keyName(candidate) === name);
	return isNode(property?.value) ? property.value : undefined;
}

/** The calls of `imageProcessorPlugin()` in a program. */
export function findPluginCalls(j: JSCodeshift, root: ReturnType<JSCodeshift>): NodeLike[] {
	return root
		.find(j.CallExpression, { callee: { type: 'Identifier', name: 'imageProcessorPlugin' } })
		.nodes() as unknown as NodeLike[];
}

/**
 * The path an expression of a config file gives, when it shows in the source: strings joined with `path.resolve()`,
 * `path.join()` or a template, from the folder of the config.
 */
function evaluatePath(node: unknown, folder: string, constants: ReadonlyMap<string, unknown>): string | undefined {
	if (!isNode(node)) return undefined;
	const literal = stringValue(node);
	if (literal !== undefined) return literal;
	if (node.type === 'Identifier') {
		if (node.name === '__dirname') return folder;
		return constants.has(node.name as string)
			? evaluatePath(constants.get(node.name as string), folder, new Map())
			: undefined;
	}
	if (node.type === 'LogicalExpression') {
		return evaluatePath(node.left, folder, constants) ?? evaluatePath(node.right, folder, constants);
	}
	if (node.type === 'MemberExpression') {
		const { object, property } = node as { object?: unknown; property?: unknown };
		const isDirectory = isNode(property) && ['dir', 'dirname'].includes(property.name as string);
		return isNode(object) && object.type === 'MetaProperty' && isDirectory ? folder : undefined;
	}
	if (node.type === 'TemplateLiteral') {
		const parts = (node.expressions as unknown[]).map((part) => evaluatePath(part, folder, constants));
		if (parts.includes(undefined)) return undefined;
		const texts = node.quasis as Array<{ value: { cooked: string } }>;
		return texts.map((text, index) => `${text.value.cooked}${parts[index] ?? ''}`).join('');
	}
	if (node.type !== 'CallExpression') return undefined;
	const callee = node.callee as NodeLike;
	const called = (isNode(callee.property) ? callee.property.name : callee.name) as string | undefined;
	if (called === 'cwd') return folder;
	if (called !== 'resolve' && called !== 'join') return undefined;
	const parts = (node.arguments as unknown[]).map((part) => evaluatePath(part, folder, constants));
	return parts.every((part) => part !== undefined) ? path.join(...parts) : undefined;
}

/** The folder the images of an app were in, or the reason why its config does not show it. */
function readSourceDir(j: JSCodeshift, appRoot: string): { directory: string } | { problem: string } {
	for (const file of findImageConfigFiles(appRoot)) {
		const root = j.withParser('ts')(readFileSync(file, 'utf-8'));
		const constants = new Map<string, unknown>();
		root.find(j.VariableDeclarator).forEach(({ node }) => {
			if (node.id.type === 'Identifier') constants.set(node.id.name, node.init);
		});
		for (const call of findPluginCalls(j, root)) {
			const options = propertyValue((call.arguments as unknown[])[0], 'options');
			const sourceDir = propertyValue(options, 'sourceDir');
			if (!sourceDir) continue;
			const directory = evaluatePath(sourceDir, appRoot, constants);
			if (directory === undefined) {
				return { problem: `sourceDir in ${path.basename(file)} is not a plain path; pass --images=<folder>` };
			}
			return { directory: path.resolve(appRoot, directory) };
		}
	}
	return { directory: path.join(appRoot, DEFAULT_SOURCE_DIR) };
}

function createCatalog(directory: string): ImageCatalog {
	const files = new Map<string, string[]>();
	const entries = existsSync(directory) ? readdirSync(directory, { recursive: true, withFileTypes: true }) : [];
	for (const entry of entries) {
		if (!entry.isFile() || !IMAGE_FILE.test(entry.name)) continue;
		const name = oldImageName(entry.name);
		files.set(name, [...(files.get(name) ?? []), path.join(entry.parentPath, entry.name)].sort());
	}
	const shown = (file: string) => path.relative(process.cwd(), file).split(path.sep).join('/');
	return {
		has: (name) => files.has(name),
		lookup: (name) => {
			const [file, ...others] = files.get(name) ?? [];
			if (file === undefined) {
				return { problem: `no image in ${shown(directory)} has this name; pass --images=<folder> if they are elsewhere` };
			}
			if (others.length > 0) {
				return { problem: `it could be ${[file, ...others].map(shown).join(' or ')}` };
			}
			return { file };
		},
	};
}

const catalogs = new Map<string, ImageCatalog>();

/**
 * The images of the app `file` belongs to.
 *
 * @param images - The folder of the images, for an app whose config does not show it or was already migrated.
 */
export function readImageCatalog(j: JSCodeshift, file: string, images: string | undefined): ImageCatalog {
	const appRoot = findAppRoot(file);
	const key = images ? path.resolve(images) : (appRoot ?? '');
	const known = catalogs.get(key);
	if (known) return known;
	const unknown = (problem: string): ImageCatalog => ({ has: () => false, lookup: () => ({ problem }) });
	let catalog: ImageCatalog;
	if (images) {
		catalog = createCatalog(key);
	} else if (appRoot === undefined) {
		catalog = unknown('no eco.config file was found above this file; pass --images=<folder>');
	} else {
		const source = readSourceDir(j, appRoot);
		catalog = 'problem' in source ? unknown(source.problem) : createCatalog(source.directory);
	}
	catalogs.set(key, catalog);
	return catalog;
}

/** The specifier that imports `target` from `file`. */
export function relativeSpecifier(file: string, target: string): string {
	const relative = path.relative(path.dirname(path.resolve(file)), target).split(path.sep).join('/');
	return relative.startsWith('.') ? relative : `./${relative}`;
}

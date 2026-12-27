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

/** The folder in the source folder of the app that the image Processor read when its options named none. */
const DEFAULT_SOURCE_DIR = 'public/assets/images';

const APP_CONFIG_FILES = ['js', 'ts', 'cjs', 'mjs', 'cts', 'mts'].map((extension) => `eco.config.${extension}`);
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

/** Whether `folder` holds an `eco.config` file, and so is the root of an app. */
export function isAppRoot(folder: string): boolean {
	return APP_CONFIG_FILES.some((name) => existsSync(path.join(folder, name)));
}

/**
 * The folder of the nearest `eco.config` file above `file`.
 *
 * @remarks
 * It asks for the files by name, so a folder above `file` may itself be a file, as when a run is given a file path.
 */
export function findAppRoot(file: string): string | undefined {
	for (let directory = path.dirname(path.resolve(file)); ; directory = path.dirname(directory)) {
		if (isAppRoot(directory)) return directory;
		if (path.dirname(directory) === directory) return undefined;
	}
}

/** How a config makes the image Processor: with its function, or with its class. */
const MAKES_PLUGIN = /\b(?:imageProcessorPlugin|new\s+ImageProcessorPlugin)\s*\(/;

/** Whether `source` calls `imageProcessorPlugin()` or `new ImageProcessorPlugin()`. */
export const makesImagePlugin = (source: string): boolean => MAKES_PLUGIN.test(source);

/** The files at the root of an app that make the image Processor. */
export function findImageConfigFiles(appRoot: string): string[] {
	return readdirSync(appRoot, { withFileTypes: true })
		.filter((entry) => entry.isFile() && CONFIG_FILE.test(entry.name) && !entry.name.endsWith('.d.ts'))
		.map((entry) => path.join(appRoot, entry.name))
		.filter((file) => makesImagePlugin(readFileSync(file, 'utf-8')));
}

/** The value of an object literal's property. */
export function propertyValue(object: unknown, name: string): NodeLike | undefined {
	if (!isNode(object) || object.type !== 'ObjectExpression') return undefined;
	const property = (object.properties as NodeLike[]).find((candidate) => keyName(candidate) === name);
	return isNode(property?.value) ? property.value : undefined;
}

/** The calls of `imageProcessorPlugin()` and `new ImageProcessorPlugin()` in a program, which take the same options. */
export function findPluginCalls(j: JSCodeshift, root: ReturnType<JSCodeshift>): NodeLike[] {
	return [
		...root.find(j.CallExpression, { callee: { type: 'Identifier', name: 'imageProcessorPlugin' } }).nodes(),
		...root.find(j.NewExpression, { callee: { type: 'Identifier', name: 'ImageProcessorPlugin' } }).nodes(),
	] as unknown as NodeLike[];
}

/** What a path in a config file may depend on: the folder of the config, and the constants of the file. */
interface PathScope {
	folder: string;
	constants: ReadonlyMap<string, unknown>;
}

/** How to read a path from each kind of expression that may hold one. */
const PATH_READERS: Readonly<Record<string, (node: NodeLike, scope: PathScope) => string | undefined>> = {
	Identifier: ({ name }, { folder, constants }) => {
		if (name === '__dirname') return folder;
		return evaluatePath(constants.get(name as string), { folder, constants: new Map() });
	},
	LogicalExpression: ({ left, right }, scope) => evaluatePath(left, scope) ?? evaluatePath(right, scope),
	MemberExpression: ({ object, property }, { folder }) => {
		const isDirectory = isNode(property) && ['dir', 'dirname'].includes(property.name as string);
		return isNode(object) && object.type === 'MetaProperty' && isDirectory ? folder : undefined;
	},
	TemplateLiteral: ({ expressions, quasis }, scope) => {
		const parts = evaluatePaths(expressions, scope);
		const texts = quasis as Array<{ value: { cooked: string } }>;
		return parts && texts.map((text, index) => `${text.value.cooked}${parts[index] ?? ''}`).join('');
	},
	CallExpression: ({ callee, arguments: args }, scope) => {
		if (!isNode(callee)) return undefined;
		const called = isNode(callee.property) ? callee.property.name : callee.name;
		if (called === 'cwd') return scope.folder;
		const parts = called === 'resolve' || called === 'join' ? evaluatePaths(args, scope) : undefined;
		return parts && path.join(...parts);
	},
};

/**
 * The path an expression of a config file gives, when it shows in the source: strings joined with `path.resolve()`,
 * `path.join()` or a template, from the folder of the config.
 */
function evaluatePath(node: unknown, scope: PathScope): string | undefined {
	if (!isNode(node)) return undefined;
	return stringValue(node) ?? PATH_READERS[node.type]?.(node, scope);
}

function evaluatePaths(nodes: unknown, scope: PathScope): string[] | undefined {
	const parts = (nodes as unknown[]).map((node) => evaluatePath(node, scope));
	return parts.every((part) => part !== undefined) ? parts : undefined;
}

/** The `srcDir` a config gives `defineConfig()`. */
function findSrcDir(j: JSCodeshift, root: ReturnType<JSCodeshift>): unknown {
	const [call] = root.find(j.CallExpression, { callee: { type: 'Identifier', name: 'defineConfig' } }).nodes();
	return propertyValue(call?.arguments[0], 'srcDir');
}

/** The folder the images of an app were in, or the reason why its config does not show it. */
function readSourceDir(j: JSCodeshift, appRoot: string): { directory: string } | { problem: string } {
	let srcDir: string | undefined;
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
			const directory = evaluatePath(sourceDir, { folder: appRoot, constants });
			if (directory === undefined) {
				return { problem: `sourceDir in ${path.basename(file)} is not a plain path; pass --images=<folder>` };
			}
			return { directory: path.resolve(appRoot, directory) };
		}
		srcDir ??= evaluatePath(findSrcDir(j, root), { folder: appRoot, constants });
	}
	return { directory: path.resolve(appRoot, srcDir ?? 'src', DEFAULT_SOURCE_DIR) };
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
				return {
					problem: `no image in ${shown(directory)} has this name; pass --images=<folder> if they are elsewhere`,
				};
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
	const relative = path
		.relative(path.dirname(path.resolve(file)), target)
		.split(path.sep)
		.join('/');
	return relative.startsWith('.') ? relative : `./${relative}`;
}

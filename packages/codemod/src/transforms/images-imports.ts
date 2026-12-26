/**
 * Which modules of an app still need `ecopages:images`, by the same test the transform migrates them with.
 */

import { type Dirent, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { JSCodeshift } from 'jscodeshift';
import { isAppRoot } from './image-catalog.ts';
import { readMdxProgram } from './mdx-code.ts';
import { isNode, parseOptions, stringValue, type NodeLike } from './source-edits.ts';

export const IMAGES_MODULE = 'ecopages:images';

/** The file types `migrate-image-imports` reads. */
export const IMAGE_IMPORT_EXTENSIONS = ['ts', 'tsx', 'js', 'jsx', 'mts', 'cts', 'mjs', 'cjs', 'md', 'mdx'];

/**
 * The places a program loads `ecopages:images`: imports, re-exports and `import()`.
 *
 * @remarks
 * A comment or a string that only names the module is none of these.
 */
export function findImagesImports(j: JSCodeshift, root: ReturnType<JSCodeshift>): NodeLike[] {
	const targetOf = (node: NodeLike) => {
		const isCall = node.type === 'CallExpression' && isNode(node.callee) && node.callee.type === 'Import';
		return isCall ? (node.arguments as unknown[])[0] : node.source;
	};
	return (root.find(j.Node).nodes() as unknown as NodeLike[]).filter(
		(node) => stringValue(targetOf(node)) === IMAGES_MODULE,
	);
}

/** Whether a file loads `ecopages:images`. One whose code names it and does not parse counts too. */
function importsImages(j: JSCodeshift, file: string): boolean {
	const source = readFileSync(file, 'utf-8');
	if (!source.includes(IMAGES_MODULE)) return false;
	const parser = j.withParser(/\.[cm]?ts$/.test(file) ? 'ts' : 'tsx');
	const parses = (text: string) => {
		try {
			parser(text, parseOptions());
			return true;
		} catch {
			return false;
		}
	};
	const program = /\.mdx?$/.test(file) ? readMdxProgram(source, parses, () => []) : undefined;
	const code = program?.source ?? source;
	if (program?.unparsed.some((text) => text.includes(IMAGES_MODULE)) || !parses(code)) return true;
	return findImagesImports(parser, parser(code, parseOptions())).length > 0;
}

/** The code of a file system error, such as `EACCES`. */
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

const isDenied = (error: unknown) => codeOf(error) === 'EACCES' || codeOf(error) === 'EPERM';

/** What a search for the modules that load `ecopages:images` found. */
export interface ImagesModuleSearch {
	importing: string[];
	/** Folders and files that may not be read, so nothing is known about the modules in them. */
	unread: string[];
}

/**
 * Searches the app at `appRoot` for modules that load `ecopages:images`; both lists are in order of their paths.
 *
 * @remarks
 * Dependencies, folders that start with a dot, the `dist` folder of the app and apps below it, which have images of
 * their own, are not its source. A symlink is followed, as jscodeshift follows it, and each folder is read once. A
 * symlink that leads back to itself holds no module.
 */
export function findModulesImportingImages(j: JSCodeshift, appRoot: string): ImagesModuleSearch {
	const importing: string[] = [];
	const unread = new Set<string>();
	const visited = new Set<string>();

	const isSource = (folder: string, name: string) =>
		!name.startsWith('.') &&
		name !== 'node_modules' &&
		!(folder === appRoot && name === 'dist') &&
		!isAppRoot(path.join(folder, name));

	const readEntry = (folder: string, entry: Dirent) => {
		const file = path.join(folder, entry.name);
		let isStatRead = false;
		try {
			const stats = statSync(file, { throwIfNoEntry: false });
			isStatRead = true;
			if (stats?.isDirectory()) {
				if (isSource(folder, entry.name)) readFolder(file);
			} else if (stats?.isFile() && IMAGE_IMPORT_EXTENSIONS.includes(path.extname(file).slice(1))) {
				if (importsImages(j, file)) importing.push(file);
			}
		} catch (error) {
			if (isDenied(error)) unread.add(isStatRead || entry.isSymbolicLink() ? file : folder);
			else if (codeOf(error) !== 'ELOOP') throw error;
		}
	};

	const readFolder = (folder: string) => {
		let entries: Dirent[];
		try {
			const realFolder = realpathSync(folder);
			if (visited.has(realFolder)) return;
			visited.add(realFolder);
			entries = readdirSync(folder, { withFileTypes: true });
		} catch (error) {
			if (!isDenied(error)) throw error;
			unread.add(folder);
			return;
		}
		for (const entry of entries) readEntry(folder, entry);
	};

	readFolder(appRoot);
	return { importing: importing.sort(), unread: [...unread].sort() };
}

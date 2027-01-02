import { findDeniedPath } from './denied-files.ts';
import { isPathInside } from './path-containment.ts';
import { realpathIfPresent } from './realpath-if-present.ts';
import { toRootRelativePath } from './root-relative-path.ts';

/**
 * The name of `file` in a message, relative to the app at `root`.
 *
 * @remarks
 * A module id is a real path, so an app reached through a link has two roots.
 */
export function displayAppFile(root: string, file: string): string {
	return toRootRelativePath(isPathInside(file, root) ? root : realpathIfPresent(root), file);
}

/**
 * The name of the denied file `file` leads to, for {@link formatDeniedBrowserFiles}, or `undefined` when it leads to
 * none ({@link findDeniedPath}).
 *
 * @param realFile - The real path of `file`, for a caller that already has it.
 */
export function describeDeniedFile(
	root: string,
	file: string,
	realFile: string = realpathIfPresent(file),
): string | undefined {
	const denied = findDeniedPath(file, realFile, root);
	if (denied === undefined) return undefined;
	const name = displayAppFile(root, file);
	return denied === file ? name : `${name}, which leads to ${displayAppFile(root, denied)}`;
}

/**
 * The error of browser code that would hold denied files.
 *
 * @param uses - One line for each use: what brings the file into browser code, and its {@link describeDeniedFile} name.
 */
export function formatDeniedBrowserFiles(uses: readonly string[]): string {
	return [
		'Browser code uses files that can hold secrets, such as .env files and keys:',
		...uses.map((use) => `  ${use}`),
		"Read the value on the server, for example in the page's `props`, and send the browser only what it may see. If the content of a file is public, rename the file. If a package ships the file, use that package on the server only, or ask its authors to rename it.",
	].join('\n');
}

/**
 * Throws when `file`, a script a page loads, by the path it was named by, leads to a denied file.
 *
 * @remarks
 * A browser build refuses the denied files it reaches itself. This is for a script it never sees, one delivered as
 * written, and for one it only gets by its real path, which no longer tells what link named it.
 */
export function assertBrowserScriptAllowed(root: string, file: string): void {
	const denied = describeDeniedFile(root, file);
	if (denied !== undefined) throw new Error(`[ecopages] ${formatDeniedBrowserFiles([describeDeniedScript(denied)])}`);
}

/** Throws when `file`, which the browser module `importer` reads and a build would put into it, leads to a denied file. */
export function assertInlinedFileAllowed(root: string, importer: string, file: string): void {
	const denied = describeDeniedFile(root, file);
	if (denied !== undefined) {
		throw new Error(
			`[ecopages] ${formatDeniedBrowserFiles([`${displayAppFile(root, importer)} reads ${denied}`])}`,
		);
	}
}

/** The {@link formatDeniedBrowserFiles} line of a denied file that no module imports: the page loads it as a script. */
export function describeDeniedScript(denied: string): string {
	return `a page loads ${denied}`;
}

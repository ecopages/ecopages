import { realpathIfPresent } from '../plugins/tsconfig-import-resolver.ts';
import { findDeniedPath } from '../utils/denied-files.ts';
import { isPathInside } from '../utils/path-containment.ts';
import { toRootRelativePath } from '../utils/root-relative-path.ts';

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
 */
export function describeDeniedFile(root: string, file: string): string | undefined {
	const denied = findDeniedPath(file, realpathIfPresent(file));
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
		'Read the value on the server and send the browser only what it may see. If the content of a file is public, rename the file.',
	].join('\n');
}

/** Throws when `file`, a script the page loads as written, is a denied file: no build looks at it. */
export function assertBrowserScriptAllowed(root: string, file: string): void {
	const denied = describeDeniedFile(root, file);
	if (denied !== undefined) throw new Error(`[ecopages] ${formatDeniedBrowserFiles([describeDeniedScript(denied)])}`);
}

/** The {@link formatDeniedBrowserFiles} line of a denied file that no module imports: the page loads it as a script. */
export function describeDeniedScript(denied: string): string {
	return `a page loads ${denied}`;
}

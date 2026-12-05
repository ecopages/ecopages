import { path } from '@ecopages/file-system/path';

const WINDOWS_DRIVE_PATH = /^[A-Za-z]:\//u;

/**
 * Converts a module id Rolldown hands to a hook into an Ecopages path.
 *
 * @remarks
 * Rolldown's resolver returns native paths, so on Windows a module id arrives with backslashes. Virtual ids
 * (`\0...`) and bare specifiers pass through unchanged.
 */
export function fromRolldownModuleId(id: string): string {
	return path.fromNative(id);
}

/**
 * @remarks
 * Query and hash suffixes describe a Rolldown module variant. Package ownership follows the underlying file.
 */
export function fileFromRolldownModuleId(id: string): string | undefined {
	const file = fromRolldownModuleId(id).replace(/[?#].*$/u, '');
	return path.isAbsolute(file) ? file : undefined;
}

/**
 * Converts a path a hook resolves into the module id form Rolldown's own resolver produces.
 *
 * @remarks
 * Rolldown keys modules by id string. On Windows its resolver returns backslash paths, so a plugin that resolved
 * the same file to a forward-slash id would make it a second module. A query or hash after the path is kept as
 * written. Only a drive-letter path is converted: a root-relative id such as `/assets/vendors/react.js` is a URL
 * an external import keeps, not a file.
 */
export function toRolldownModuleId(id: string): string {
	if (!WINDOWS_DRIVE_PATH.test(id)) return id;
	const suffixIndex = id.search(/[?#]/u);
	return suffixIndex === -1
		? path.toNative(id)
		: `${path.toNative(id.slice(0, suffixIndex))}${id.slice(suffixIndex)}`;
}

/**
 * Whether `id` is a root-relative URL such as `/assets/vendors/react.js` rather than a file.
 *
 * @remarks
 * Rolldown's resolver returns a Windows file with a drive, so a root-relative id there is a URL an external import
 * keeps. On other hosts the two cannot be told apart and the id stays a path. `windows` defaults to the host and is
 * a parameter for tests.
 */
export function isRootRelativeUrlId(id: string, windows: boolean = process.platform === 'win32'): boolean {
	return windows && id.startsWith('/') && !id.startsWith('//');
}

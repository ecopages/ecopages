import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { resolvePackagePath, toPackagePath } from './package-path.ts';
import { isPathInside } from './path-containment.ts';

/** The prefix of the key of a source file outside the app root, which names the file by its package. */
const PACKAGE_KEY_PREFIX = 'package:';

/**
 * The key a build records for the source file `filePath`, and the key a later process looks the file up by.
 *
 * @remarks
 * A file is keyed by its real path, so it has one key whichever path reaches it. A file inside the real path of
 * `rootDir`, and not under a `node_modules` folder there, is keyed by its path relative to the root. Any other file,
 * such as a workspace package the app links or a package a deploy copied into `node_modules`, is keyed
 * `package:<name>@<version>/<path inside the package>` ({@link toPackagePath}). Neither depends on where the app
 * sits, so a build moved to another folder, at another depth, still finds every file it recorded; a path relative to
 * the root would climb out of it, and a start at another depth would compute another key. A file outside the root
 * and outside any package with a name has no such identity, so keying it fails, in `ecopages build` and
 * `ecopages dev` alike.
 *
 * @throws When `filePath` is outside `rootDir` and outside any package whose `package.json` has a name.
 */
export function toSourceKey(rootDir: string, filePath: string): string {
	const key = findSourceKey(rootDir, filePath);
	if (key !== undefined) return key;
	const absolute = path.resolve(rootDir, filePath);
	throw new Error(
		`${absolute} is outside the app root ${rootDir} and outside any package with a name, so neither ecopages build nor ecopages dev can name it by a path that survives a move. Move the file under the app root, or into a package whose package.json has a name.`,
	);
}

/**
 * The {@link toSourceKey} key of `filePath`, or `undefined` for a file that has none, which no build recorded: the
 * form for a lookup, where such a file is simply not found.
 */
export function findSourceKey(rootDir: string, filePath: string): string | undefined {
	const realRoot = toRealPath(path.resolve(rootDir));
	const realFile = toRealPath(path.resolve(rootDir, filePath));
	const relative = isPathInside(realFile, realRoot) ? path.relative(realRoot, realFile) : undefined;
	if (relative !== undefined && !relative.split('/').includes('node_modules')) return relative;
	const packagePath = toPackagePath(realFile);
	return packagePath ? `${PACKAGE_KEY_PREFIX}${packagePath}` : relative;
}

/** Whether `key` names a file outside the app root by its package. */
export function isPackageSourceKey(key: string): boolean {
	return key.startsWith(PACKAGE_KEY_PREFIX);
}

/**
 * The real path of `file`: for a file not on disk, the real path of its nearest folder that is, joined with the rest
 * of the path.
 */
function toRealPath(file: string): string {
	const missing: string[] = [];
	let existing = file;
	while (!fileSystem.exists(existing)) {
		const parent = path.dirname(existing);
		if (parent === existing) return file;
		missing.unshift(path.basename(existing));
		existing = parent;
	}
	return path.join(fileSystem.realpath(existing), ...missing);
}

/**
 * The file a {@link toSourceKey} key names for the app at `rootDir`: a root-relative key against the root, and a
 * package key in the package the app installs ({@link resolvePackagePath}).
 */
export function resolveSourceKey(rootDir: string, key: string): string {
	if (key.startsWith(PACKAGE_KEY_PREFIX)) return resolvePackagePath(rootDir, key.slice(PACKAGE_KEY_PREFIX.length));
	return path.resolve(rootDir, key);
}

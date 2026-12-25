import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

/**
 * The nearest folder that exists at or above `dir`.
 *
 * @remarks
 * A root can be missing too: a Windows drive that is not mounted, or a network share that is not reachable.
 *
 * @param {string} dir An absolute path.
 * @param {{ isDirectory: (dir: string) => boolean, dirname: (dir: string) => string }} host
 */
export function nearestExistingFolder(
	dir,
	host = { isDirectory: (folder) => fileSystem.isDirectory(folder), dirname: path.dirname },
) {
	let folder = dir;
	while (!host.isDirectory(folder)) {
		const parent = host.dirname(folder);
		if (parent === folder) throw new Error(`Cannot create ${dir}: ${folder} does not exist.`);
		folder = parent;
	}
	return folder;
}

import { fileSystem } from '@ecopages/file-system';

/** The real path of `file`, or `file` when it was deleted since. */
export function realpathIfPresent(file: string): string {
	try {
		return fileSystem.realpath(file);
	} catch {
		return file;
	}
}

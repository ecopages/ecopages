import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { resolveProjectModulePath } from '../../plugins/tsconfig-import-resolver.ts';

const FOREIGN_STUB_SPECIFIER = /^ecopages-[\w-]+-foreign-stub:/;

/**
 * Resolves a specifier to a local file: a relative or tsconfig path import of the app's own files, or an absolute
 * file path that exists.
 *
 * @remarks
 * Core's grouped content-script entries import each script by its absolute path, so without the absolute case a
 * script reached only through such an entry would be absent from a scan. A foreign stub names no file.
 */
export function resolveLocalModulePath(projectRoot: string, fromFile: string, specifier: string): string | undefined {
	if (FOREIGN_STUB_SPECIFIER.test(specifier)) return undefined;
	const filePath = specifier.replace(/[?#].*$/, '');
	if (path.isAbsolute(filePath)) return fileSystem.exists(filePath) ? filePath : undefined;
	return resolveProjectModulePath(projectRoot, fromFile, specifier, { preserveBarrel: true });
}

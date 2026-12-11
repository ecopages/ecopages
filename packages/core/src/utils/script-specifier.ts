import { path } from '@ecopages/file-system/path';

const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/u;

/**
 * Whether a `dependencies.scripts` `src` names a package entry instead of a file beside its declaration.
 *
 * @remarks
 * A path relative to the declaring file starts with `./` or `../`, and an absolute one with `/` or a drive letter, on every host. Anything else is a
 * package specifier such as `@acme/ui/elements`, so `'x.script.ts'` is the package `x.script.ts`, not a sibling file.
 */
export function isScriptPackageSpecifier(src: string): boolean {
	return (
		!src.startsWith('./') &&
		!src.startsWith('../') &&
		!path.isAbsolute(src) &&
		!WINDOWS_DRIVE_PATH.test(src) &&
		!src.includes('://')
	);
}

/**
 * Resolves a package specifier a script declares to the real path of the file it names, as
 * `resolveScriptPackageSpecifier` does.
 *
 * @remarks
 * Resolution reads the installed packages and loads the resolver, so only the build and dev runtimes supply one
 * (`BuildRuntime`); a sealed start resolves nothing and reads the build's record of each specifier.
 */
export type ScriptSpecifierResolver = (
	rootDir: string,
	fromDir: string,
	specifier: string,
	declaringFile: string,
) => string;

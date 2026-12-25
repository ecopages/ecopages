import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { ResolverFactory } from 'oxc-resolver';
import { describeRefusedImport } from '../assets/asset-processing-service/processors/stylesheet/stylesheet-warnings.ts';
import { findDeniedPath } from '../utils/denied-files.ts';
import { isImportableStylesheet } from './stylesheet-kinds.ts';

/** Resolves as Tailwind v4 resolves the file of an `@import` or `@reference`. */
const stylesheetResolver = new ResolverFactory({
	conditionNames: ['style'],
	extensions: ['.css'],
	mainFields: ['style'],
	symlinks: false,
});

const moduleExtensions = ['.js', '.json', '.node', '.ts'];

/** Resolve as Tailwind v4 resolves the module of a `@plugin` or `@config`: as an `import`, then as a `require`. */
const moduleResolvers = ['import', 'require'].map(
	(condition) =>
		new ResolverFactory({ conditionNames: ['node', condition], extensions: moduleExtensions, symlinks: false }),
);

/**
 * The file `specifier` names from `folder`, by the path that names it, links included. Throws when there is none.
 *
 * @remarks
 * The caches are emptied first, so a file created or a `package.json` edited in development counts at once. A path to
 * an existing file is taken as it is, since a resolver reads a `#` or a `?` in it as the start of a suffix.
 */
function locate(resolvers: readonly ResolverFactory[], specifier: string, folder: string): string {
	if (/^\.\.?\//u.test(specifier) || path.isAbsolute(specifier)) {
		const file = path.resolve(folder, specifier);
		if (fileSystem.exists(file) && !fileSystem.isDirectory(file)) return file;
	}
	for (const resolver of resolvers) {
		resolver.clearCache();
		const { path: file } = resolver.sync(folder, specifier);
		if (file) return path.fromNative(file);
	}
	throw new Error(`Can't resolve ${JSON.stringify(specifier)} in ${folder}`);
}

/**
 * The real path of the stylesheet Tailwind v4 reads for an `@import` or `@reference` of `specifier` in `folder`.
 * Throws when nothing resolves, and when the file is not a stylesheet ({@link isImportableStylesheet}).
 *
 * @remarks
 * Tailwind puts the content of any file it finds into the CSS, or into its error, so the file is judged before it is
 * read. A relative path, a package, a `#` import of a `package.json` and a folder with a `style` all resolve here.
 *
 * @param target - What to resolve in place of `specifier`, such as the path of a tsconfig alias.
 */
export function resolveTailwindStylesheet(specifier: string, folder: string, target = specifier): string {
	const real = fileSystem.realpath(locate([stylesheetResolver], target, folder));
	if (!isImportableStylesheet(real)) throw new Error(`${describeRefusedImport(specifier, folder, real)}.`);
	return real;
}

/**
 * Throws when `file`, which a `@plugin` or `@config` of `specifier` in `folder` names, leads to a denied file
 * ({@link findDeniedPath}).
 *
 * @remarks
 * The error of a module that does not parse quotes its content, so the file is judged before it is loaded.
 */
export function assertTailwindModuleAllowed(specifier: string, folder: string, file: string, appRoot: string): void {
	const denied = findDeniedPath(file, fileSystem.realpath(file), appRoot);
	if (denied === undefined) return;
	throw new Error(
		`The @plugin or @config ${JSON.stringify(specifier)} in ${folder} names ${denied}, which can hold secrets, so it is not loaded.`,
	);
}

/**
 * The real path of the module Tailwind v4 loads for a `@plugin` or `@config` of `specifier` in `folder`. Throws when
 * nothing resolves, and when it leads to a denied file ({@link assertTailwindModuleAllowed}).
 */
export function resolveTailwindModule(specifier: string, folder: string, appRoot: string): string {
	const file = locate(moduleResolvers, specifier, folder);
	assertTailwindModuleAllowed(specifier, folder, file, appRoot);
	return fileSystem.realpath(file);
}

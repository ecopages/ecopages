import { clearBarePackageResolverCaches, resolveBarePackageBrowserEntry } from '../plugins/tsconfig-import-resolver.ts';

/** The error for a script specifier no package provides, naming the specifier and the file that declares it. */
function unresolvedSpecifierError(declaringFile: string, specifier: string, fromDir: string): Error {
	return new Error(
		`[ecopages] ${declaringFile}: cannot resolve the script \`${specifier}\` from ${fromDir}. A script \`src\` that does not start with \`./\`, \`../\` or \`/\` names a package entry, resolved like an import from that file, so install the package and check its \`exports\`. A script file beside the declaring file starts with \`./\`.`,
	);
}

/**
 * Resolves a package specifier a script declares to the real path of the file it names.
 *
 * @param rootDir - The app root, which scopes the resolver cache.
 * @param fromDir - The folder of the declaring file, where resolution starts, so a package the declaring file's own
 * package depends on resolves as it does for an import there.
 * @param declaringFile - The declaring file, which an error names.
 *
 * @remarks
 * It resolves as the bundler resolves a package a Browser Script imports (`resolveBarePackageBrowserEntry`): the
 * package `exports` with the `import` condition. A failed lookup is retried once after dropping what the resolver
 * cached, so a package installed after the first miss, as in a running dev server, is found without a restart.
 *
 * @throws When no installed package provides the specifier.
 */
export function resolveScriptPackageSpecifier(
	rootDir: string,
	fromDir: string,
	specifier: string,
	declaringFile: string,
): string {
	const found = findScriptPackageSpecifier(rootDir, fromDir, specifier);
	if (found === undefined) throw unresolvedSpecifierError(declaringFile, specifier, fromDir);
	return found;
}

/**
 * The real path of the file a package specifier names, as {@link resolveScriptPackageSpecifier} resolves it, or
 * `undefined` when no installed package provides it.
 */
export function findScriptPackageSpecifier(rootDir: string, fromDir: string, specifier: string): string | undefined {
	let found = resolveBarePackageBrowserEntry(rootDir, specifier, fromDir);
	if (found === undefined) {
		clearBarePackageResolverCaches();
		found = resolveBarePackageBrowserEntry(rootDir, specifier, fromDir);
	}
	return found?.path;
}

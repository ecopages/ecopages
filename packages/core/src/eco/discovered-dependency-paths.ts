import type { EcoComponentConfig } from '../types/contracts.ts';
import { resolvePackagePath } from '../utils/package-path.ts';
import { packageSourceKey, sourceKeyDir, type SourceKeys } from '../utils/source-key.ts';
import { getDiscoveredStylesheets, getDiscoveredWatchFiles } from './discovered-dependencies.ts';

const PACKAGE_ENTRY_SEPARATOR = '|';

/**
 * Writes a package stylesheet as discovery stores it: the folder of the importing module, then the package path
 * (`src/components|some-lib@1.2.0/css/style.css`).
 *
 * @remarks
 * The folder is where the package resolves from, as Node resolves it. It is the key of the importing module's
 * folder ({@link sourceKeyDir}): relative to the app root, empty for the root itself, and
 * `package:<name>@<version>/<folder>` in a package. `|` never appears in either part.
 */
export function formatPackageStylesheetEntry(importerKey: string, packagePath: string): string {
	return `${sourceKeyDir(importerKey)}${PACKAGE_ENTRY_SEPARATOR}${packagePath}`;
}

function parsePackageStylesheetEntry(entry: string): { importerDir: string; packagePath: string } {
	const separator = entry.lastIndexOf(PACKAGE_ENTRY_SEPARATOR);
	return separator === -1
		? { importerDir: '', packagePath: entry }
		: { importerDir: entry.slice(0, separator), packagePath: entry.slice(separator + 1) };
}

/**
 * One stylesheet discovery recorded for a declaration.
 *
 * @remarks
 * A package stylesheet is keyed by its package path and carries it as `fromPackage`. Its file is set when this
 * process can locate the folder of the module that imports it and that folder resolves the package, as Node
 * resolves it; `ecopages start`, which reads no source, does without it.
 */
export type DiscoveredStylesheet = { sourceKey: string; filepath?: string; fromPackage?: string };

/** The inferred stylesheets of one declaration. */
export type ResolvedDiscoveredStylesheets = {
	imported: DiscoveredStylesheet[];
	plainModules: DiscoveredStylesheet[];
};

/**
 * The stylesheets discovery recorded for a declaration.
 *
 * @remarks
 * A local stylesheet is stored by its source key and a package one by the folder of its importing module and its
 * package path ({@link formatPackageStylesheetEntry}). {@link resolvePackagePath} finds the package one from that
 * folder in the package installed now, so another store layout or a linked workspace package's own dependency
 * resolves the file where it is, not where the build saw it.
 */
export function resolveDiscoveredStylesheets(
	config: EcoComponentConfig | undefined,
	keys: SourceKeys,
): ResolvedDiscoveredStylesheets {
	const { imported, plainModules, packages } = getDiscoveredStylesheets(config);
	const packageEntries = new Set(packages);
	const toStylesheet = (entry: string): DiscoveredStylesheet => {
		if (!packageEntries.has(entry)) return { sourceKey: entry };
		const { importerDir, packagePath } = parsePackageStylesheetEntry(entry);
		const fromDir = keys.locate(importerDir);
		const filepath = fromDir === undefined ? undefined : resolvePackagePath(fromDir, packagePath);
		return {
			sourceKey: packageSourceKey(packagePath),
			fromPackage: packagePath,
			...(filepath ? { filepath } : {}),
		};
	};
	return { imported: imported.map(toStylesheet), plainModules: plainModules.map(toStylesheet) };
}

/**
 * Every inferred stylesheet of a declaration that development watches, as real paths.
 *
 * @remarks
 * A package stylesheet installed under `node_modules` is left out, as the development watcher ignores that
 * directory; one in a linked workspace package stays a watch path. A stylesheet this process cannot locate names a
 * file it never compiled, which no edit reaches.
 */
export function resolveInferredStylesheets(config: EcoComponentConfig | undefined, keys: SourceKeys): string[] {
	const { imported, plainModules } = resolveDiscoveredStylesheets(config, keys);
	return [...imported, ...plainModules]
		.flatMap((style) => style.filepath ?? keys.locate(style.sourceKey) ?? [])
		.filter((file) => !file.split('/').includes('node_modules'));
}

/** The watch files discovery recorded for a declaration that this process can locate, as paths. */
export function resolveDiscoveredWatchFiles(config: EcoComponentConfig | undefined, keys: SourceKeys): string[] {
	return getDiscoveredWatchFiles(config).flatMap((key) => keys.locate(key) ?? []);
}

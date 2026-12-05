import type { EcoComponentConfig } from '../types/contracts.ts';
import { isPackageSourceKey, packageSourceKey, type SourceKeys } from '../utils/source-key.ts';
import { getDiscoveredStylesheets, getDiscoveredWatchFiles } from './discovered-dependencies.ts';

/**
 * One stylesheet discovery recorded for a declaration, by the source key of the file its import resolved to.
 *
 * @remarks
 * A stylesheet a package import named carries the key's path as `fromPackage` (`some-lib@1.2.0/css/style.css` for a
 * package outside the app root), which only changes how it is processed.
 */
export type DiscoveredStylesheet = { sourceKey: string; fromPackage?: string };

/** The inferred stylesheets of one declaration. */
export type ResolvedDiscoveredStylesheets = {
	imported: DiscoveredStylesheet[];
	plainModules: DiscoveredStylesheet[];
};

const PACKAGE_KEY_PREFIX_LENGTH = packageSourceKey('').length;

/**
 * The stylesheets discovery recorded for a declaration.
 *
 * @remarks
 * Each is the file the build resolved, by key, so a package stylesheet names the version that build compiled: a
 * process that compiled it locates the file through the package folder it recorded, and `ecopages start` serves it
 * by key alone.
 */
export function resolveDiscoveredStylesheets(config: EcoComponentConfig | undefined): ResolvedDiscoveredStylesheets {
	const { imported, plainModules, packages } = getDiscoveredStylesheets(config);
	const packageKeys = new Set(packages);
	const toStylesheet = (sourceKey: string): DiscoveredStylesheet =>
		packageKeys.has(sourceKey)
			? {
					sourceKey,
					fromPackage: isPackageSourceKey(sourceKey) ? sourceKey.slice(PACKAGE_KEY_PREFIX_LENGTH) : sourceKey,
				}
			: { sourceKey };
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
	const { imported, plainModules } = resolveDiscoveredStylesheets(config);
	return [...imported, ...plainModules]
		.flatMap((style) => keys.locate(style.sourceKey) ?? [])
		.filter((file) => !file.split('/').includes('node_modules'));
}

/** The watch files discovery recorded for a declaration that this process can locate, as paths. */
export function resolveDiscoveredWatchFiles(config: EcoComponentConfig | undefined, keys: SourceKeys): string[] {
	return getDiscoveredWatchFiles(config).flatMap((key) => keys.locate(key) ?? []);
}

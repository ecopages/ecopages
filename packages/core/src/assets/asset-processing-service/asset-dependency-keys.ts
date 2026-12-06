import { path } from '@ecopages/file-system/path';
import { contentHash } from '../../utils/content-hash.ts';
import { toPackagePath } from '../../utils/package-path.ts';
import type { SourceKeys } from '../../utils/source-key.ts';
import { fileAssetSourceKey } from './file-asset-source.ts';
import type { AssetDefinition } from './assets.types.ts';

function generateHash(content: string): string {
	return BigInt(`0x${contentHash(content, 16)}`).toString(10);
}

function getBundledSourceSignature(dep: AssetDefinition, keys: SourceKeys): string[] {
	const bundledSourceFilepaths = dep.bundledSourceFilepaths;
	return bundledSourceFilepaths?.length
		? [
				`bundled-sources:${generateHash(JSON.stringify(bundledSourceFilepaths.map((filePath) => keys.key(filePath))))}`,
			]
		: [];
}

function sortedEntries(record: Record<string, string> | undefined): [string, string][] | undefined {
	return record
		? Object.entries(record).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
		: undefined;
}

function getScriptDependencyBuildSignature(dep: AssetDefinition): string | undefined {
	if (dep.kind !== 'script') {
		return undefined;
	}

	const bundleOptions = dep.bundleOptions;
	const signature = {
		bundle: dep.bundle,
		classic: dep.classic,
		excludeFromHtml: dep.excludeFromHtml,
		groupedBundle: dep.groupedBundle,
		naming: bundleOptions?.naming,
		external: bundleOptions?.external,
		minify: bundleOptions?.minify,
		define: sortedEntries(bundleOptions?.define),
		treeshaking: bundleOptions?.treeshaking,
		splitting: bundleOptions?.splitting,
		excludeAppBuildPlugins: bundleOptions?.excludeAppBuildPlugins?.toSorted(),
		plugins: bundleOptions?.plugins?.map((plugin) => [plugin.name, plugin.cacheKey ?? null]),
	};

	return generateHash(JSON.stringify(signature));
}

/**
 * @remarks
 * A content asset is identified by its text, and a node-module script by its package path, not by where the
 * package is installed. A node-module script declared by a project path, inside the root and not under
 * `node_modules`, is keyed as a source file is, so a sealed start keys it without reading the source tree.
 */
function getSourceSignature(dep: AssetDefinition, keys: SourceKeys): string[] {
	if (dep.source === 'file') {
		return [fileAssetSourceKey(keys, dep)];
	}
	if (dep.source === 'node-module') {
		if (!path.isAbsolute(dep.importPath)) return [dep.importPath];
		if (keys.isProjectPath(dep.importPath)) return [keys.key(dep.importPath)];
		const packagePath = toPackagePath(dep.importPath);
		return [packagePath ? `package:${packagePath}` : keys.key(dep.importPath)];
	}
	const parts = [`content:${generateHash(dep.content)}`];
	if ('processingOrigin' in dep && dep.processingOrigin) {
		parts.push(`origin:${dep.processingOriginKey ?? keys.key(dep.processingOrigin)}`);
	}
	return parts;
}

/**
 * The identity of a dependency: two dependencies with one key are built, cached and served as one.
 *
 * @remarks
 * It keys deduplication, the {@link AssetProcessingService} cache and in-flight sharing, and the production
 * asset ledger (`AppRuntime.processedAssets`), where the app-wide browser build records each script it bundles.
 *
 * Script dependencies include a build signature: bundle flags, grouped-bundle metadata and every
 * `bundleOptions` field, with each plugin as its name and `cacheKey`. `NODE_ENV` and plugin objects are left
 * out, so a plugin factory that captures an option which changes its output must set `cacheKey`.
 * `attributes` (hashed) and `inline` join the key so dedupe and cache reuse do not collapse declarations that
 * would emit different tags or files. `fromPackage` joins it too: a stylesheet a package import named is never
 * bundled into a Page stylesheet, so a list holding it packages differently from one that declares the same file.
 * `name` only names output files and is left out.
 *
 * A file is keyed by its `sourceKey`, or else by the key `keys` makes for its path; bundled sources are keyed the
 * same way. A node-module script keys by its package path, so, like a source key, the key survives moving the
 * project, to any folder depth, or reinstalling its packages in another store layout.
 * A content asset is hashed as written. A plugin `cacheKey` must not capture an absolute path for the same reason.
 *
 * Runtime minify in the file script processor still follows `NODE_ENV` via
 * `isProduction`, not `bundleOptions.minify`.
 */
export function getAssetDependencyKey(dep: AssetDefinition, keys: SourceKeys): string {
	const parts: string[] = [dep.kind, dep.source, ...getSourceSignature(dep, keys)];

	if ('position' in dep && dep.position) {
		parts.push(dep.position);
	}

	if (dep.inline) {
		parts.push('inline');
	}

	parts.push(...getBundledSourceSignature(dep, keys));

	if ('packageRole' in dep && dep.packageRole) {
		parts.push(`package:${dep.packageRole}`);
	}

	if ('fromPackage' in dep && dep.fromPackage) {
		parts.push(`from:${dep.fromPackage}`);
	}

	if ((dep.kind === 'script' || dep.kind === 'stylesheet') && dep.attributes) {
		parts.push(`attrs:${generateHash(JSON.stringify(dep.attributes))}`);
	}

	const scriptBuildSignature = getScriptDependencyBuildSignature(dep);
	if (scriptBuildSignature) {
		parts.push(`build:${scriptBuildSignature}`);
	}

	return parts.join(':');
}

/**
 * The key of a dependency declared for the app-wide browser build.
 *
 * @remarks
 * The app-wide build and dependency preparation (the Integration hook and `ensureGroupedScriptsBundle`)
 * set `groupedBundle` and `bundle`. This key leaves both out of {@link getAssetDependencyKey}, so a declaration
 * keys the same before and after, including when `ecopages start` restores the build without running it. It
 * names no Integration: the ledger records one output per dependency key, so a script two Integrations declare
 * is one entry of the build.
 */
export function getDeclaredDependencyKey(dependency: AssetDefinition, keys: SourceKeys): string {
	const declared =
		dependency.kind === 'script' ? { ...dependency, groupedBundle: undefined, bundle: undefined } : dependency;
	return getAssetDependencyKey(declared, keys);
}

export function deduplicateAssetDependencies(deps: AssetDefinition[], keys: SourceKeys): AssetDefinition[] {
	const seen = new Map<string, AssetDefinition>();

	for (const dep of deps) {
		const key = getAssetDependencyKey(dep, keys);
		if (!seen.has(key)) {
			seen.set(key, dep);
		}
	}

	return Array.from(seen.values());
}

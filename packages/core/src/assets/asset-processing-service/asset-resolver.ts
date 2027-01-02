import { path } from '@ecopages/file-system/path';
import { distPublicUrl } from '../dist-public-url.ts';
import { fileSystem } from '@ecopages/file-system';
import { isPathInside } from '../../utils/path-containment.ts';
import { escapeInlineScript, escapeScriptEnd } from '../../utils/html-escaping.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { SourceKeys } from '../../utils/source-key.ts';
import type { AssetDefinition, ContentScriptAsset, JsonScriptAsset, ProcessedAsset } from './assets.types.ts';
import type { AssetProcessingIntegration } from './asset-processing-integration.ts';
import { deduplicateAssetDependencies } from './asset-dependency-keys.ts';
import { ensureGroupedScriptsBundle } from './grouped-script-bundles.ts';
import { finalizeProcessedAsset } from './finalize-processed-asset.ts';

/**
 * Turns declared Dependencies into the processed assets a Page links.
 *
 * @remarks
 * Renderers depend on this contract only. A sealed `ecopages start` answers it from the asset ledger
 * ({@link LedgerAssetResolver}); `ecopages build` and `ecopages dev` answer it with `AssetProcessingService`, which
 * runs the Processors.
 */
export interface AssetResolver {
	/**
	 * Resolves `deps`, deduplicated and shaped by `integration`'s `prepareAssetDependencies` hook.
	 *
	 * @remarks
	 * Returned order is unspecified: re-associate outputs with inputs through dependency metadata such as
	 * `groupedBundle`, not by index.
	 */
	processDependencies(
		deps: AssetDefinition[],
		integration: AssetProcessingIntegration | undefined,
	): Promise<ProcessedAsset[]>;
	/** Resolves `deps` as {@link processDependencies} does, in declaration order. */
	processDependenciesInDeclarationOrder(
		deps: AssetDefinition[],
		integration: AssetProcessingIntegration | undefined,
	): Promise<ProcessedAsset[]>;
}

/**
 * Applies the deduplication and Integration preparation every {@link AssetResolver} runs first.
 *
 * @remarks
 * The production prebuild uses it to collect scripts under the same dependency keys that rendering later
 * looks up in `AppRuntime.processedAssets`.
 */
export function prepareAssetDependencies(
	deps: AssetDefinition[],
	integration: AssetProcessingIntegration | undefined,
	keys: SourceKeys,
): AssetDefinition[] {
	const dedupedDeps = deduplicateAssetDependencies(deps, keys);
	return ensureGroupedScriptsBundle(integration?.prepareAssetDependencies?.(dedupedDeps) ?? dedupedDeps);
}

/** Whether `dep` is a content script, which is written into the document as it is. */
export function isContentScript(dep: AssetDefinition): dep is ContentScriptAsset | JsonScriptAsset {
	return dep.kind === 'script' && dep.source === 'content';
}

/**
 * The inline asset of a content script: an authored classic script or a data script.
 *
 * @remarks
 * Nothing processes, caches or records it, in development or production, so `ecopages start` writes it from the
 * declaration it reads, and a sealed ledger needs no entry for it.
 */
export function toContentProcessedAsset(dep: ContentScriptAsset | JsonScriptAsset): ProcessedAsset {
	return {
		kind: 'script',
		inline: true,
		content: dep.attributes?.type === undefined ? escapeInlineScript(dep.content) : escapeScriptEnd(dep.content),
		position: dep.position,
		attributes: dep.attributes,
		...(dep.requiredElementAttribute !== undefined
			? { requiredElementAttribute: dep.requiredElementAttribute }
			: {}),
		packageRole: dep.packageRole,
	};
}

/** Converts a file under the client output directory into its public URL. */
function distFileUrl(config: EcoPagesAppConfig, filepath: string): string | undefined {
	const distDir = config.absolutePaths.distDir;
	if (!path.isAbsolute(filepath) || !isPathInside(filepath, distDir)) return undefined;

	return distPublicUrl(config.basePath, distDir, filepath);
}

/** Whether `value` is a filesystem path rather than an already-public URL. */
function isFilesystemPath(config: EcoPagesAppConfig, value: string): boolean {
	if (value.startsWith('http://') || value.startsWith('https://') || value.startsWith('//')) {
		return false;
	}

	if (!path.isAbsolute(value)) {
		return false;
	}

	if (isPathInside(value, config.absolutePaths.distDir)) {
		return true;
	}

	if (config.rootDir && isPathInside(value, config.rootDir)) {
		return true;
	}

	return /^[A-Za-z]:\//.test(path.fromNative(value));
}

/** Returns the public URL of one processed asset: its `srcUrl` when public, else the URL of its emitted file. */
export function resolveProcessedAssetSrcUrl(config: EcoPagesAppConfig, processed: ProcessedAsset): string | undefined {
	if (processed.srcUrl) {
		if (!isFilesystemPath(config, processed.srcUrl)) return processed.srcUrl;
		const srcUrlFromPath = distFileUrl(config, processed.srcUrl);
		if (srcUrlFromPath) return srcUrlFromPath;
	}

	return processed.filepath ? distFileUrl(config, processed.filepath) : undefined;
}

/**
 * Returns the emitted form of `dep` the production build recorded, if any.
 *
 * @remarks
 * A recorded output that is gone is an error: serving the Page without it would drop its styles or scripts.
 */
export function lookupRecordedAsset(config: EcoPagesAppConfig, dep: AssetDefinition): ProcessedAsset | undefined {
	const recorded = requireAppRuntime(config).processedAssets.lookup(dep);
	if (recorded?.filepath && !fileSystem.exists(recorded.filepath)) {
		throw new Error(
			`The production build recorded ${path.relative(config.rootDir, recorded.filepath)} but it is missing. Run \`ecopages build\` again.`,
		);
	}
	return recorded;
}

/**
 * The {@link AssetResolver} of a sealed `ecopages start`: every dependency resolves to the output the restored asset
 * ledger records for it, and nothing is compiled, written or read from the source tree.
 *
 * @remarks
 * A content script needs no record ({@link toContentProcessedAsset}). Any other dependency the ledger does not record
 * is an error naming it, since `ecopages build` records everything the app serves.
 */
export class LedgerAssetResolver implements AssetResolver {
	private readonly config: EcoPagesAppConfig;

	constructor(config: EcoPagesAppConfig) {
		this.config = config;
	}

	async processDependencies(
		deps: AssetDefinition[],
		integration: AssetProcessingIntegration | undefined,
	): Promise<ProcessedAsset[]> {
		return prepareAssetDependencies(deps, integration, requireAppRuntime(this.config).sourceKeys).map((dep) =>
			isContentScript(dep) ? toContentProcessedAsset(dep) : this.requireRecordedAsset(dep),
		);
	}

	processDependenciesInDeclarationOrder(
		deps: AssetDefinition[],
		integration: AssetProcessingIntegration | undefined,
	): Promise<ProcessedAsset[]> {
		return this.processDependencies(deps, integration);
	}

	private requireRecordedAsset(dep: AssetDefinition): ProcessedAsset {
		const recorded = lookupRecordedAsset(this.config, dep);
		if (!recorded) {
			throw new Error(
				`The production build did not record the ${dep.kind} ${requireAppRuntime(this.config).processedAssets.describe(dep)}. Run \`ecopages build\` again.${
					dep.kind === 'script'
						? ' If it is the browser module of a Component, import that Component from app.ts, an Endpoint or a Page.'
						: ''
				}`,
			);
		}
		return finalizeProcessedAsset(recorded, (processed) => resolveProcessedAssetSrcUrl(this.config, processed));
	}
}

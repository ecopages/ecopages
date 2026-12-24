import { path } from '@ecopages/file-system/path';
import type { SourceKeys } from '../utils/source-key.ts';

function normalizeSourcePath(sourcePath: string): string {
	return path.resolve(sourcePath);
}

type CollectHtmlCacheSourceDependencyPathsInput = {
	routeFile: string;
	processedAssets: readonly { sourceKey?: string; bundledSourceKeys?: readonly string[] }[];
	/** Locates the processed assets' source keys; a key it cannot locate names a file no edit reaches. */
	keys: SourceKeys;
	graphDependencyPaths?: ReadonlySet<string>;
	routeModulePaths?: readonly string[];
	additionalSourcePaths?: readonly string[];
};

/**
 * Merges route, graph, processed-asset, and caller-supplied source paths for HTML cache invalidation.
 */
export function collectHtmlCacheSourceDependencyPaths(input: CollectHtmlCacheSourceDependencyPathsInput): string[] {
	const sourcePaths = new Set<string>([normalizeSourcePath(input.routeFile)]);

	for (const additionalPath of [...(input.additionalSourcePaths ?? []), ...(input.routeModulePaths ?? [])]) {
		sourcePaths.add(normalizeSourcePath(additionalPath));
	}

	if (input.graphDependencyPaths) {
		for (const graphPath of input.graphDependencyPaths) {
			sourcePaths.add(normalizeSourcePath(graphPath));
		}
	}

	for (const asset of input.processedAssets) {
		for (const sourceKey of [...(asset.sourceKey ? [asset.sourceKey] : []), ...(asset.bundledSourceKeys ?? [])]) {
			const file = input.keys.locate(sourceKey);
			if (file !== undefined) sourcePaths.add(normalizeSourcePath(file));
		}
	}

	return [...sourcePaths];
}

import type { BuildInputDependencyIndex } from '../build/cache/build-input-dependency-index.ts';
import { findIntegrationForFile } from '../plugins/find-integration-for-file.ts';

/**
 * Whether the browser loads the module at `filePath` with the Page at `pageFile`, through any number of imports.
 *
 * @remarks
 * The index records the direct imports of each module the dev server served. A module of another Integration than the
 * Page's is a boundary there: the Page holds its Components as HTML and loads none of its imports, so the walk stops at
 * one, although a page elsewhere may have loaded them.
 */
export function pageLoadsModule(
	inputIndex: BuildInputDependencyIndex,
	integrations: readonly { extensions: readonly string[] }[],
	pageFile: string,
	filePath: string,
): boolean {
	const pageIntegration = findIntegrationForFile(integrations, pageFile);
	const isBoundary = (file: string) => {
		const integration = findIntegrationForFile(integrations, file);
		return integration !== undefined && integration !== pageIntegration;
	};
	const visited = new Set([pageFile]);
	for (const module of visited) {
		if (module === filePath) return true;
		if (isBoundary(module)) continue;
		for (const imported of inputIndex.sourcePaths({ consumer: 'entrypoint', key: module })) visited.add(imported);
	}
	return false;
}

import type { AssetDefinition, FileScriptAsset, NodeModuleScriptAsset } from './assets.types.ts';

/**
 * Whether the production app-wide browser build can bundle this dependency as a script entry.
 *
 * @remarks
 * An entry is a file, or the file a package specifier resolves to. A content script is written into the document
 * as authored, so it is never an entry.
 */
export function isBundleableScript(dep: AssetDefinition): dep is FileScriptAsset | NodeModuleScriptAsset {
	return (
		dep.kind === 'script' &&
		(dep.source === 'file' || dep.source === 'node-module') &&
		dep.bundle !== false &&
		dep.classic !== true &&
		dep.inline !== true
	);
}

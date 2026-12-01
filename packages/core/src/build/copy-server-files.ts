import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { PRODUCTION_ASSET_LEDGER_FILENAME } from './production-asset-ledger.ts';
import { PRODUCTION_ROUTES_FILENAME } from './production-route-list.ts';
import { FIXED_SERVER_GRAPH_ENTRY_FILES } from './rolldown/server-graph-plugins.ts';
import {
	getServerBundleOutputPaths,
	SERVER_BUNDLE_MANIFEST_FILENAME,
	SERVER_BUNDLE_PACKAGE_FILENAME,
} from './server-bundle-deploy-manifest.ts';
import { SERVER_MODULES_MANIFEST_FILENAME } from './server/server-modules-manifest.ts';

/**
 * Names of the files the build writes into `dist/server/` itself.
 *
 * @remarks
 * Some are written after `serverFiles` are copied, so the existing-file check alone would let the build overwrite
 * a declared file silently, or let a declared file stand in for one the build skipped.
 */
const BUILD_WRITTEN_SERVER_FILES = new Set([
	...Object.values(FIXED_SERVER_GRAPH_ENTRY_FILES),
	SERVER_BUNDLE_MANIFEST_FILENAME,
	SERVER_BUNDLE_PACKAGE_FILENAME,
	SERVER_MODULES_MANIFEST_FILENAME,
	PRODUCTION_ROUTES_FILENAME,
	PRODUCTION_ASSET_LEDGER_FILENAME,
]);

/**
 * Copies `serverFiles` globs into `dist/server/` under each file's basename.
 *
 * @remarks
 * Production `import.meta.dirname` is the emitted module directory, so declared
 * files land next to those modules. Two matches that share a basename fail the
 * build.
 */
export async function copyDeclaredServerFiles(appConfig: EcoPagesAppConfig): Promise<void> {
	const patterns = appConfig.serverFiles;
	if (!patterns || patterns.length === 0) {
		return;
	}

	const { serverOutdir } = getServerBundleOutputPaths(appConfig);
	const matches = await fileSystem.glob(patterns, { cwd: appConfig.rootDir });
	const copiedNames = new Map<string, string>();

	for (const relative of matches) {
		const source = path.resolve(appConfig.rootDir, relative);
		if (!fileSystem.exists(source) || fileSystem.isDirectory(source)) {
			continue;
		}
		const name = path.basename(relative);
		if (BUILD_WRITTEN_SERVER_FILES.has(name)) {
			throw new Error(
				`serverFiles cannot copy "${relative}": ${name} is a file the build writes into dist/server/. Rename it, or move it to public/.`,
			);
		}
		const existing = copiedNames.get(name);
		if (existing) {
			throw new Error(
				`serverFiles copy collision: "${existing}" and "${relative}" both copy to ${name} in dist/server/. Use unique names, or move the files to public/.`,
			);
		}
		const destination = path.join(serverOutdir, name);
		if (fileSystem.exists(destination)) {
			throw new Error(
				`serverFiles copy would overwrite ${name} in dist/server/. Use a unique basename, or move the file to public/.`,
			);
		}
		copiedNames.set(name, relative);
		fileSystem.copyFile(source, destination);
	}
}

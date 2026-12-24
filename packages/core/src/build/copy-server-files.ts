import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { PRODUCTION_ASSET_LEDGER_FILENAME } from './production-asset-ledger.ts';
import { PRODUCTION_ROUTES_FILENAME } from './production-route-list.ts';
import { FIXED_SERVER_GRAPH_ENTRY_FILES } from './rolldown/server-graph-plugins.ts';
import { getServerBundleOutputPaths, SERVER_BUNDLE_PACKAGE_FILENAME } from './server-bundle-deploy-manifest.ts';
import { SERVER_BUNDLE_MANIFEST_FILENAME } from '../deployment/production-bundle.ts';
import { SERVER_MODULES_MANIFEST_FILENAME } from './server/server-modules-manifest.ts';

/**
 * Names of the files the build writes into `dist/server/` itself.
 *
 * @remarks
 * Some are written after `serverFiles` are copied, so the existing-file check alone would let the build overwrite
 * a declared file silently, or let a declared file stand in for one the build skipped. Held in lower case and
 * compared that way, since a case-insensitive file system (Windows, macOS by default) takes `MANIFEST.JSON` for
 * `manifest.json`; collisions between declared files are compared the same way.
 */
const BUILD_WRITTEN_SERVER_FILES = new Set(
	[
		...Object.values(FIXED_SERVER_GRAPH_ENTRY_FILES),
		SERVER_BUNDLE_MANIFEST_FILENAME,
		SERVER_BUNDLE_PACKAGE_FILENAME,
		SERVER_MODULES_MANIFEST_FILENAME,
		PRODUCTION_ROUTES_FILENAME,
		PRODUCTION_ASSET_LEDGER_FILENAME,
	].map((name) => name.toLowerCase()),
);

/** The files and links to files the `serverFiles` globs match, relative to the app root. */
export async function listDeclaredServerFiles(appConfig: EcoPagesAppConfig): Promise<string[]> {
	const patterns = appConfig.serverFiles;
	if (!patterns || patterns.length === 0) return [];
	const matches = await fileSystem.glob(patterns, { cwd: appConfig.rootDir });
	return matches.filter((relative) => {
		const source = path.resolve(appConfig.rootDir, relative);
		return fileSystem.exists(source) && !fileSystem.isDirectory(source);
	});
}

/**
 * Copies `serverFiles` globs into `dist/server/` under each file's basename.
 *
 * @remarks
 * Production `import.meta.dirname` is the emitted module directory, so declared
 * files land next to those modules. Two matches that share a basename fail the
 * build, and so does a match that is not a regular file, since a copy of a pipe
 * waits for a writer. A link is copied as the file it leads to, since `dist/` is deployed
 * without what lies outside it.
 */
export async function copyDeclaredServerFiles(appConfig: EcoPagesAppConfig): Promise<void> {
	const { serverOutdir } = getServerBundleOutputPaths(appConfig);
	const copiedNames = new Map<string, string>();

	for (const relative of await listDeclaredServerFiles(appConfig)) {
		const source = path.resolve(appConfig.rootDir, relative);
		const name = path.basename(relative);
		const key = name.toLowerCase();
		if (BUILD_WRITTEN_SERVER_FILES.has(key)) {
			throw new Error(
				`serverFiles cannot copy "${relative}": ${name} is a file the build writes into dist/server/. Rename it, or move it to public/.`,
			);
		}
		const existing = copiedNames.get(key);
		if (existing) {
			throw new Error(
				`serverFiles copy collision: "${existing}" and "${relative}" both copy to ${name} in dist/server/. Use unique names, or move the files to public/.`,
			);
		}
		if (!fileSystem.stat(source).isFile) {
			throw new Error(
				`serverFiles cannot copy "${relative}": it is not a regular file, such as a pipe. Name only files in serverFiles.`,
			);
		}
		const destination = path.join(serverOutdir, name);
		if (fileSystem.exists(destination)) {
			throw new Error(
				`serverFiles copy would overwrite ${name} in dist/server/. Use a unique basename, or move the file to public/.`,
			);
		}
		copiedNames.set(key, relative);
		fileSystem.cloneFile(source, destination);
	}
}

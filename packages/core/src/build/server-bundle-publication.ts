import { randomUUID } from 'node:crypto';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { SERVER_BUNDLE_MANIFEST_FILENAME } from './server-bundle-deploy-manifest.ts';
import { SERVER_BUNDLE_FILENAME } from '../utils/resolve-entry-file.ts';

/**
 * Creates a sibling staging directory at the same depth as the published bundle.
 *
 * @remarks
 * The server build computes paths to external packages from its output directory. A sibling directory
 * gives those paths the same relative base as the published files.
 */
export function createServerBundleStagingDirectory(serverOutdir: string): string {
	const parentDir = path.dirname(serverOutdir);
	const stagingDir = path.join(parentDir, `.${path.basename(serverOutdir)}.staging-${randomUUID()}`);
	fileSystem.ensureDir(stagingDir);
	return stagingDir;
}

/**
 * Publishes the staged server entry beside the emitted Page modules.
 *
 * @remarks
 * Publish the loader after its dependencies, then the deploy manifest that makes the bundle visible to
 * `ecopages start`.
 * A collision is rejected before any file moves, since a Page or a declared server file may already use the name.
 */
export function publishServerBundle(stagingDir: string, serverOutdir: string): void {
	const entries = fileSystem.readdir(stagingDir).map(({ name }) => name);
	const entryPoints = [SERVER_BUNDLE_FILENAME, SERVER_BUNDLE_MANIFEST_FILENAME];
	for (const name of entryPoints) {
		if (!entries.includes(name)) {
			throw new Error(`Server bundle staging directory is missing ${name}: ${stagingDir}`);
		}
	}
	fileSystem.ensureDir(serverOutdir);
	const emitted = new Set(fileSystem.readdir(serverOutdir).map(({ name }) => name));
	for (const name of entries) {
		if (emitted.has(name)) {
			throw new Error(
				`Server bundle would overwrite ${name} in ${serverOutdir}. Give the server file a unique name.`,
			);
		}
	}
	for (const name of [...entries.filter((name) => !entryPoints.includes(name)), ...entryPoints]) {
		fileSystem.rename(path.join(stagingDir, name), path.join(serverOutdir, name));
	}
}

/** Removes an unpublished staging generation after a failed build. */
export function removeServerBundleStagingDirectory(stagingDir: string): void {
	if (fileSystem.exists(stagingDir)) fileSystem.remove(stagingDir);
}

import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	exportDiscoveryRecords,
	restoreDiscoveryRecords,
	type DiscoveryRecords,
} from '../plugins/component-import-discovery.ts';
import { SERVER_BUNDLE_MANIFEST_FILENAME } from './server-bundle-deploy-manifest.ts';

/** Where a CLI build prepared the server graph, and where it is published. */
export type PreparedServerGraph = {
	/** The staging directory the graph was emitted into and the build renders from. */
	serverDir: string;
	/** `<distDir>/server`, where `ecopages start` finds the graph. */
	distServerDir: string;
};

/** Environment variable naming the file `prepare-server-graph.js` writes its {@link PreparedServerGraph} to. */
export const SERVER_GRAPH_RESULT_ENV = 'ECOPAGES_SERVER_GRAPH_RESULT';

/**
 * The directory a CLI build prepares the server graph in: a hidden sibling of `<distDir>`, outside the directory the
 * build empties.
 *
 * @remarks
 * The graph's paths to installed packages and the config's source location are relative to its own directory, so the
 * staging directory sits at the same depth as `<distDir>/server` and the graph works unchanged at both places. It is
 * not named `server`, so `ecopages start`, which looks for `<dir>/server/manifest.json`, never takes a graph whose
 * build or preview was killed before publication.
 */
export function serverGraphStagingRoot(distServerDir: string): string {
	const distDir = path.dirname(distServerDir);
	return path.join(path.dirname(distDir), `.${path.basename(distDir)}.server-graph`);
}

export function serverGraphStagingDir(distServerDir: string): string {
	return path.join(serverGraphStagingRoot(distServerDir), 'staged');
}

/**
 * The discovery records the graph build made, left in the staged graph for the build that renders from it and
 * removed when the graph is published.
 */
const SERVER_GRAPH_DISCOVERY_FILENAME = 'discovery.json';

export function writeServerGraphDiscovery(serverDir: string, projectRoot: string): void {
	fileSystem.write(
		path.join(serverDir, SERVER_GRAPH_DISCOVERY_FILENAME),
		JSON.stringify(exportDiscoveryRecords(projectRoot)),
	);
}

/** Restores the discovery records a staged graph carries; a published graph carries none. */
export function restoreServerGraphDiscovery(serverDir: string, projectRoot: string): void {
	const file = path.join(serverDir, SERVER_GRAPH_DISCOVERY_FILENAME);
	if (!fileSystem.exists(file)) return;
	restoreDiscoveryRecords(projectRoot, JSON.parse(fileSystem.readFileSync(file).toString()) as DiscoveryRecords);
}

export function writePreparedServerGraph(resultFile: string, prepared: PreparedServerGraph): void {
	fileSystem.write(resultFile, JSON.stringify(prepared));
}

export function readPreparedServerGraph(resultFile: string): PreparedServerGraph {
	return JSON.parse(fileSystem.readFileSync(resultFile).toString()) as PreparedServerGraph;
}

/**
 * Publishes a prepared server graph after the build that rendered from it has exited, or removes it.
 *
 * @remarks
 * The build writes the deploy manifest into the graph only when the app needs a server (Explicit Routes, Endpoints or
 * request-time Pages), so a static-only build leaves no `<distDir>/server`. The whole directory is renamed at once,
 * after its process exited, so no running process reads from a moved directory and `start` never sees half a graph.
 */
export function publishServerGraph(prepared: PreparedServerGraph): 'published' | 'discarded' {
	if (!fileSystem.exists(path.join(prepared.serverDir, SERVER_BUNDLE_MANIFEST_FILENAME))) {
		discardServerGraph(prepared);
		return 'discarded';
	}
	const discovery = path.join(prepared.serverDir, SERVER_GRAPH_DISCOVERY_FILENAME);
	if (fileSystem.exists(discovery)) fileSystem.remove(discovery);
	if (fileSystem.exists(prepared.distServerDir)) fileSystem.remove(prepared.distServerDir);
	fileSystem.ensureDir(path.dirname(prepared.distServerDir));
	fileSystem.rename(prepared.serverDir, prepared.distServerDir);
	discardServerGraph(prepared);
	return 'published';
}

/** Removes the staging directory of a prepared server graph, after it was published or when its build failed or needed no server. */
export function discardServerGraph(prepared: PreparedServerGraph): void {
	const stagingRoot = serverGraphStagingRoot(prepared.distServerDir);
	if (fileSystem.exists(stagingRoot)) fileSystem.remove(stagingRoot);
}

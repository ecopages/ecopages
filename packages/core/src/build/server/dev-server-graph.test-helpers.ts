import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { DevServerGraph } from './dev-server-graph.ts';

/** This package's folder, which a test app installs as `@ecopages/core`. */
const CORE_PACKAGE_DIR = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../..');

/**
 * Gives an app made in a test the dev server graph `ecopages dev` would, for an entry in its work directory that
 * imports nothing, so its Pages, Endpoints and scripts load in process as they do in dev.
 *
 * @remarks
 * The app installs core as an app does, declared in its `package.json` and linked as `node_modules/@ecopages/core`:
 * the graph keeps core external and runs every module on that one copy, so a module imports core by its package name,
 * never by a path into its source. The graph does not restart: the test owns the app.
 */
export async function attachDevServerGraph(appConfig: EcoPagesAppConfig): Promise<DevServerGraph> {
	const manifest = path.join(appConfig.rootDir, 'package.json');
	if (!fs.existsSync(manifest)) {
		fs.writeFileSync(manifest, JSON.stringify({ type: 'module', dependencies: { '@ecopages/core': '*' } }));
	}
	const coreLink = path.join(appConfig.rootDir, 'node_modules/@ecopages/core');
	if (!fs.existsSync(coreLink)) {
		fs.mkdirSync(path.dirname(coreLink), { recursive: true });
		fs.symlinkSync(CORE_PACKAGE_DIR, coreLink, 'dir');
	}
	const outdir = path.join(appConfig.absolutePaths.workDir, 'server-graph', 'test');
	const entry = path.join(appConfig.absolutePaths.workDir, 'server-graph', 'test-app.ts');
	fs.mkdirSync(path.dirname(entry), { recursive: true });
	fs.writeFileSync(entry, 'export {};\n');
	const graph = new DevServerGraph(appConfig, {
		outdir,
		serverEntryPath: entry,
		restart: () => {},
		startedAt: Date.now(),
		sourceConfig: path.join(appConfig.rootDir, 'eco.config.ts'),
	});
	await graph.start();
	requireAppRuntime(appConfig).devServerGraph = graph;
	return graph;
}

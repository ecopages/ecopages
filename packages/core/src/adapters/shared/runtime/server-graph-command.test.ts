import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import {
	configGraphCacheDir,
	loadConfigGraph,
	releaseServerGraph,
	removeStaleConfigGraphs,
} from './server-graph-command.ts';

describe('configGraphCacheDir', () => {
	let root: string | undefined;

	afterEach(() => {
		if (root) rmSync(root, { recursive: true, force: true });
		root = undefined;
	});

	it("uses the config folder's node_modules when it has one", () => {
		root = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-config-cache-')));
		mkdirSync(path.join(root, 'node_modules'));

		expect(configGraphCacheDir(root)).toBe(path.join(root, 'node_modules/.cache/ecopages-config'));
	});

	it('uses the nearest node_modules above a config folder that has none, and creates nothing in it', () => {
		root = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-config-cache-')));
		mkdirSync(path.join(root, 'node_modules'));
		const configDir = path.join(root, 'config/site');
		mkdirSync(configDir, { recursive: true });

		expect(configGraphCacheDir(configDir)).toBe(path.join(root, 'node_modules/.cache/ecopages-config'));
		expect(readdirSync(path.join(root, 'config'))).toEqual(['site']);
		expect(readdirSync(configDir)).toEqual([]);
	});
});

describe('removeStaleConfigGraphs', () => {
	let cacheDir: string | undefined;

	afterEach(() => {
		if (cacheDir) rmSync(path.dirname(cacheDir), { recursive: true, force: true });
		cacheDir = undefined;
	});

	it('removes the folders of builds whose process is gone and keeps those of running builds', () => {
		cacheDir = path.join(path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-config-graphs-'))), 'cache');
		const exited = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], {
			encoding: 'utf8',
		});
		const deadPid = Number(exited.stdout);
		for (const name of [`${process.pid}-running`, `${deadPid}-killed`, 'unnamed']) {
			mkdirSync(path.join(cacheDir, name), { recursive: true });
		}

		removeStaleConfigGraphs(cacheDir);

		expect(readdirSync(cacheDir)).toEqual([`${process.pid}-running`]);
	});

	it('does nothing when no build left a folder', () => {
		cacheDir = path.join(path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-config-graphs-'))), 'cache');

		removeStaleConfigGraphs(cacheDir);

		expect(existsSync(cacheDir)).toBe(false);
	});
});

describe('releaseServerGraph', () => {
	let root: string | undefined;

	afterEach(() => {
		if (root) rmSync(root, { recursive: true, force: true });
		root = undefined;
	});

	function graph(files: Record<string, string>): { configGraphDir: string; serverDir: string } {
		root = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-release-')));
		const configGraphDir = path.join(root, 'config-graph');
		const serverDir = path.join(root, 'dist/server');
		mkdirSync(configGraphDir, { recursive: true });
		mkdirSync(serverDir, { recursive: true });
		for (const [name, content] of Object.entries(files)) writeFileSync(path.join(serverDir, name), content);
		return { configGraphDir, serverDir };
	}

	it('removes the config graph and a graph of its own build that has no deploy manifest', () => {
		const lease = { ...graph({ 'server-modules.json': JSON.stringify({ buildId: 'own' }) }), buildId: 'own' };

		releaseServerGraph(lease);

		expect(existsSync(lease.configGraphDir)).toBe(false);
		expect(existsSync(lease.serverDir)).toBe(false);
	});

	it('keeps a finished graph, even when what ran after the build failed', () => {
		const lease = {
			...graph({ 'server-modules.json': JSON.stringify({ buildId: 'own' }), 'manifest.json': '{}' }),
			buildId: 'own',
		};

		releaseServerGraph(lease);

		expect(existsSync(lease.serverDir)).toBe(true);
	});

	it('keeps a graph that another build wrote since', () => {
		const lease = { ...graph({ 'server-modules.json': JSON.stringify({ buildId: 'other' }) }), buildId: 'own' };

		releaseServerGraph(lease);

		expect(existsSync(lease.serverDir)).toBe(true);
	});
});

describe('loadConfigGraph', () => {
	let root: string | undefined;

	afterEach(() => {
		if (root) rmSync(root, { recursive: true, force: true });
		root = undefined;
	});

	it('records the source config, the project files it imports, and the module it loaded', async () => {
		root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-config-graph-'))));
		const config = path.join(root, 'eco.config.ts');
		const options = path.join(root, 'src/lib/options.ts');
		const title = path.join(root, 'src/lib/title.ts');
		mkdirSync(path.dirname(options), { recursive: true });
		writeFileSync(title, "export const title = 'Graph';\n");
		writeFileSync(options, "import { title } from './title';\nexport const options = { title };\n");
		writeFileSync(
			config,
			"import { options } from './src/lib/options';\nexport default { rootDir: import.meta.dirname, defaultMetadata: options };\n",
		);
		const outdir = path.join(root, 'node_modules/.cache/ecopages-config/graph');

		const appConfig = await loadConfigGraph(config, outdir, 'browser-build');

		expect(appConfig.absolutePaths.config).toBe(config);
		expect([...appConfig.absolutePaths.configModuleFiles].sort()).toEqual([config, options, title].sort());
		expect(appConfig.absolutePaths.configModule).toMatch(new RegExp(`^${outdir}/.+\\.mjs$`, 'u'));
		expect(appConfig.defaultMetadata.title).toBe('Graph');
	});
});

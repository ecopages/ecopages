import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { writeServerBundleDeployManifest } from '../build/server-bundle-deploy-manifest.ts';
import { requireBuildRuntime } from '../utils/app-runtime.ts';
import { registerPreparedServerGraphApp, takePreparedServerGraphApp } from '../deployment/server-graph.ts';
import { loadEcoPagesConfig } from './load-eco-config.ts';
import { loadServeConfigFromServerGraph } from './load-serve-config.ts';
import { ECOPAGES_CONFIG_FILE_ENV } from './resolve-eco-config-path.ts';

/** An `eco.serve.mjs` whose one Integration is a serve half named `recorded`, and the manifest that names it. */
function writeServeConfig(graphDir: string, data: Record<string, unknown> = {}): void {
	fs.mkdirSync(graphDir, { recursive: true });
	fs.writeFileSync(
		path.join(graphDir, 'eco.serve.mjs'),
		`export const data = ${JSON.stringify({ rootFromGraph: '../..', integrations: [{ module: 'test:recorded', options: {} }], ...data })};
export default () => ({
	data,
	integrations: [{ name: 'recorded', extensions: ['.recorded.ts'], bundlesPageDependencies: false, acceptsParams: true, integrationDependencies: [], renderer: () => ({}) }],
});`,
	);
	fs.writeFileSync(
		path.join(graphDir, 'manifest.json'),
		JSON.stringify({ serverEntry: 'app.mjs', serveConfig: 'eco.serve.mjs' }),
	);
}

describe('loadServeConfigFromServerGraph', () => {
	let tempDir: string;
	let configPath: string;
	let graphDir: string;
	const location = () => ({ url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig: configPath });

	beforeEach(() => {
		tempDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-config-graph-'))));
		vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, undefined);
		vi.stubEnv('ECOPAGES_BASE_URL', undefined);
		configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(configPath, "throw new Error('a start imported the config');");
		graphDir = path.join(tempDir, 'dist/server');
		writeServeConfig(graphDir, { baseUrl: 'https://recorded.example', srcDir: 'app' });
	});

	afterEach(() => {
		takePreparedServerGraphApp(graphDir);
		vi.unstubAllEnvs();
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	async function prepareBuild() {
		fs.writeFileSync(configPath, `export default { rootDir: ${JSON.stringify(tempDir)} };`);
		const prepared = await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });
		registerPreparedServerGraphApp(graphDir, prepared, {});
		return prepared;
	}

	it('returns the recorded serve config, with its serve Integrations and no Processor or loader, never importing the config', async () => {
		const appConfig = await loadServeConfigFromServerGraph(location(), { cwd: tempDir });

		expect(appConfig.rootDir).toBe(tempDir);
		expect(appConfig.baseUrl).toBe('https://recorded.example');
		expect(appConfig.absolutePaths.srcDir).toBe(path.join(tempDir, 'app'));
		expect(appConfig.integrations.map(({ name, serve }) => [name, serve.module])).toEqual([
			['recorded', 'test:recorded'],
		]);
		expect(appConfig.processors.size).toBe(0);
		expect(appConfig.loaders.size).toBe(0);
	});

	it('fails, naming both files, when configFile names another config than the graph was built from', async () => {
		fs.writeFileSync(path.join(tempDir, 'site.config.ts'), 'export default {};');

		await expect(
			loadServeConfigFromServerGraph(location(), { cwd: tempDir, configFile: 'site.config.ts' }),
		).rejects.toThrow(/site\.config\.ts.*eco\.config\.ts.*--config/su);
	});

	it('accepts at a start without the source tree a second link to the config, which the build accepted by real path', async () => {
		const prepared = await prepareBuild();
		const link = path.join(tempDir, 'linked.config.ts');
		fs.symlinkSync('eco.config.ts', link);
		await expect(
			loadServeConfigFromServerGraph(location(), { cwd: tempDir, configFile: 'linked.config.ts' }),
		).resolves.toBe(prepared);
		writeServerBundleDeployManifest(prepared, path.join(graphDir, 'app.mjs'), {
			outputDir: graphDir,
			sourceConfigAliases: requireBuildRuntime(prepared).acceptedConfigSpellings,
		});
		takePreparedServerGraphApp(graphDir);
		fs.rmSync(link);
		fs.rmSync(configPath);
		const reads = (['exists', 'realpath', 'readFileSync'] as const).map((method) => vi.spyOn(fileSystem, method));

		const appConfig = await loadServeConfigFromServerGraph(location(), {
			cwd: tempDir,
			configFile: 'linked.config.ts',
		});

		expect(appConfig.baseUrl).toBe('https://recorded.example');
		expect(
			reads
				.flatMap((spy) => spy.mock.calls)
				.filter(([file]) => !String(file).startsWith(path.join(tempDir, 'dist'))),
		).toEqual([]);
	});

	it('fails under ecopages build, asking to set it in the config file, for directories that move distDir', async () => {
		await prepareBuild();

		await expect(
			loadServeConfigFromServerGraph(location(), {
				cwd: tempDir,
				directories: { distDir: 'out', workDir: '.eco' },
			}),
		).rejects.toThrow(
			/loadEcoPagesConfig\(\{ directories \}\) sets distDir to .*out.*eco\.config\.ts.*Set distDir in eco\.config\.ts/su,
		);
	});

	it('fails under ecopages build for directories that move workDir', async () => {
		await prepareBuild();

		await expect(
			loadServeConfigFromServerGraph(location(), {
				cwd: tempDir,
				directories: { distDir: 'dist', workDir: '.work' },
			}),
		).rejects.toThrow(/sets workDir to .*\.work.*Set workDir in eco\.config\.ts/su);
	});

	it('returns the app ecopages build prepared for directories the config file sets', async () => {
		const prepared = await prepareBuild();

		const appConfig = await loadServeConfigFromServerGraph(location(), {
			cwd: tempDir,
			directories: { distDir: path.join(tempDir, 'dist'), workDir: '.eco' },
		});

		expect(appConfig).toBe(prepared);
	});

	it('applies the work directory when no build prepared the app, as for a host outside the CLI', async () => {
		const appConfig = await loadServeConfigFromServerGraph(location(), {
			cwd: tempDir,
			directories: { distDir: 'dist', workDir: '.work' },
		});

		expect(appConfig.absolutePaths.distDir).toBe(path.join(tempDir, 'dist/client'));
		expect(appConfig.absolutePaths.workDir).toBe(path.join(tempDir, '.work'));
	});

	it('fails for directories that name another output than the bundle the graph runs from', async () => {
		await expect(
			loadServeConfigFromServerGraph(location(), {
				cwd: tempDir,
				directories: { distDir: 'out', workDir: '.work' },
			}),
		).rejects.toThrow(/sets distDir to .*out, but the server graph in .* runs from its own build output .*dist/su);
	});

	/**
	 * @remarks
	 * The graph's folder is `releases/v1/server`, as Node names it through `dist -> releases/v1`, and the process works
	 * in another folder. The root resolves from the graph, so it is `releases`, and the output is the bundle, not
	 * `releases/dist`.
	 */
	it('lays the app out from the bundle the graph runs from, whatever the working directory and the links to it', async () => {
		const bundle = path.join(tempDir, 'releases/v1');
		const releaseGraph = path.join(bundle, 'server');
		writeServeConfig(releaseGraph);
		const elsewhere = path.join(tempDir, 'elsewhere');
		fs.mkdirSync(elsewhere);

		const appConfig = await loadServeConfigFromServerGraph(
			{ url: path.toFileUrl(releaseGraph).href, cwd: '../..', sourceConfig: '../../src/eco.config.ts' },
			{ cwd: elsewhere, configFile: 'src/eco.config.ts' },
		);

		expect(appConfig.rootDir).toBe(path.join(tempDir, 'releases'));
		expect(appConfig.absolutePaths.distDir).toBe(path.join(bundle, 'client'));
		expect(appConfig.absolutePaths.config).toBe(path.join(releaseGraph, 'eco.serve.mjs'));
	});

	it('imports no serve config the deploy manifest names through a link out of the bundle', async () => {
		const outside = path.join(tempDir, 'outside.mjs');
		fs.writeFileSync(outside, "throw new Error('imported the serve config outside the bundle');");
		fs.rmSync(path.join(graphDir, 'eco.serve.mjs'));
		fs.symlinkSync('../../outside.mjs', path.join(graphDir, 'eco.serve.mjs'));

		await expect(loadServeConfigFromServerGraph(location(), { cwd: tempDir })).rejects.toThrow(
			/serve config .*dist\/server\/eco\.serve\.mjs links outside .*dist\./su,
		);
	});
});

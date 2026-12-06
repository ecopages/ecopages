import fs from 'node:fs';
import os from 'node:os';
import { createRecordingFileSystem, installFileSystem, nodeFs } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineConfig } from './define-config.ts';
import { finalizeEcoPagesConfig } from './assembly/finalize-config.ts';
import { loadEcoPagesConfig, loadEcoPagesConfigFromServerGraph, loadEcoPagesUserConfig } from './load-eco-config.ts';
import { registerPreparedServerGraphApp, takePreparedServerGraphApp } from '../deployment/server-graph.ts';
import { setupAppRuntimePlugins } from '../build/app-build-manifest-runtime.ts';
import {
	ECOPAGES_CONFIG_FILE_ENV,
	resolveEcoConfigPath,
	resolveEcoConfigPathFromServerBundle,
	resolveUserConfigRootDir,
} from './resolve-eco-config-path.ts';

describe('defineConfig', () => {
	it('returns the same object synchronously', () => {
		const input = defineConfig({ rootDir: '/tmp/app' });
		expect(defineConfig(input)).toBe(input);
	});
});

describe('resolveEcoConfigPath', () => {
	let tempDir: string;

	beforeEach(() => {
		tempDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-config-resolve-')));
		vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, undefined);
	});

	afterEach(() => {
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	it('defaults to eco.config.ts in cwd', () => {
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(configPath, 'export default {}');
		expect(resolveEcoConfigPath({ cwd: tempDir })).toBe(configPath);
	});

	it('honors explicit configFile relative to cwd', () => {
		const customPath = path.join(tempDir, 'eco.config.staging.ts');
		fs.writeFileSync(customPath, 'export default {}');
		expect(resolveEcoConfigPath({ cwd: tempDir, configFile: 'eco.config.staging.ts' })).toBe(customPath);
	});

	it('honors ECOPAGES_CONFIG_FILE', () => {
		const customPath = path.join(tempDir, 'custom.ts');
		fs.writeFileSync(customPath, 'export default {}');
		vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, customPath);
		expect(resolveEcoConfigPath({ cwd: tempDir })).toBe(customPath);
	});

	it('takes configFile over ECOPAGES_CONFIG_FILE, and the variable over eco.config.ts', () => {
		for (const name of ['eco.config.ts', 'from-env.ts', 'from-option.ts']) {
			fs.writeFileSync(path.join(tempDir, name), 'export default {}');
		}
		vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, 'from-env.ts');

		expect(resolveEcoConfigPath({ cwd: tempDir, configFile: 'from-option.ts' })).toBe(
			path.join(tempDir, 'from-option.ts'),
		);
		expect(resolveEcoConfigPath({ cwd: tempDir })).toBe(path.join(tempDir, 'from-env.ts'));
	});

	it('fails, naming <cwd>/eco.config.ts, when no config file exists', () => {
		expect(() => resolveEcoConfigPath({ cwd: tempDir })).toThrow(
			`Ecopages config file not found: ${path.join(tempDir, 'eco.config.ts')}`,
		);
	});

	it('ignores the emitted config of an unnamed output directory', () => {
		const emittedPath = path.join(tempDir, 'dist', 'server', 'eco.config.mjs');
		fs.mkdirSync(path.dirname(emittedPath), { recursive: true });
		fs.writeFileSync(emittedPath, 'export default {}');

		expect(resolveEcoConfigPath({ cwd: tempDir, preferEmitted: true, required: false })).toBeUndefined();
	});

	it('prefers the emitted config for production startup', () => {
		const sourcePath = path.join(tempDir, 'eco.config.ts');
		const emittedPath = path.join(tempDir, 'dist', 'server', 'eco.config.mjs');
		fs.mkdirSync(path.dirname(emittedPath), { recursive: true });
		fs.writeFileSync(sourcePath, 'export default {}');
		fs.writeFileSync(emittedPath, 'export default {}');

		expect(resolveEcoConfigPath({ cwd: tempDir, preferEmitted: true, distDir: 'dist' })).toBe(emittedPath);
	});

	describe('when the running entry is a server bundle', () => {
		const originalEntry = process.argv[1];
		let sourcePath: string;
		let emittedPath: string;

		beforeEach(() => {
			sourcePath = path.join(tempDir, 'eco.config.ts');
			emittedPath = path.join(tempDir, 'dist', 'server', 'eco.config.mjs');
			fs.mkdirSync(path.dirname(emittedPath), { recursive: true });
			fs.writeFileSync(sourcePath, 'export default {}');
			fs.writeFileSync(emittedPath, 'export default {}');
		});

		afterEach(() => {
			process.argv[1] = originalEntry;
		});

		it('prefers the emitted config of the running server graph, whatever imported it', () => {
			process.argv[1] = path.join(tempDir, 'server.js');
			expect(
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir },
					{ dir: path.dirname(emittedPath), cwd: tempDir },
				),
			).toBe(emittedPath);
		});

		it('keeps eco.config.ts for a source entry', () => {
			process.argv[1] = path.join(tempDir, 'app.ts');
			expect(resolveEcoConfigPath({ cwd: tempDir })).toBe(sourcePath);
		});

		it('takes the emitted config of the running server graph when createApp names the file it was built from', () => {
			process.argv[1] = path.join(tempDir, 'server.js');
			expect(
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir, configFile: 'eco.config.ts' },
					{ dir: path.dirname(emittedPath), cwd: tempDir, sourceConfig: sourcePath },
				),
			).toBe(emittedPath);
		});

		it('takes the emitted config when createApp names a link to the config the graph was built from', () => {
			fs.symlinkSync('eco.config.ts', path.join(tempDir, 'alias.config.ts'));
			expect(
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir, configFile: 'alias.config.ts' },
					{ dir: path.dirname(emittedPath), cwd: tempDir, sourceConfig: fs.realpathSync(sourcePath) },
				),
			).toBe(emittedPath);
		});

		it("accepts the running graph's own emitted config as configFile", () => {
			process.argv[1] = path.join(tempDir, 'server.js');
			expect(
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir, configFile: emittedPath },
					{ dir: path.dirname(emittedPath), cwd: tempDir, sourceConfig: sourcePath },
				),
			).toBe(emittedPath);
		});

		it('fails, naming both files, when createApp names another config than the graph was built from', () => {
			process.argv[1] = path.join(tempDir, 'server.js');
			const otherPath = path.join(tempDir, 'site.config.ts');
			fs.writeFileSync(otherPath, 'export default {}');

			expect(() =>
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir, configFile: 'site.config.ts' },
					{ dir: path.dirname(emittedPath), cwd: tempDir, sourceConfig: sourcePath },
				),
			).toThrow(/site\.config\.ts.*eco\.config\.ts.*--config/su);
		});

		it('fails on a mismatch even when the run step pinned ECOPAGES_CONFIG_FILE to the emitted config', () => {
			process.argv[1] = path.join(tempDir, 'server.js');
			vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, emittedPath);

			expect(() =>
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir, configFile: 'site.config.ts' },
					{ dir: path.dirname(emittedPath), cwd: tempDir, sourceConfig: sourcePath },
				),
			).toThrow(/site\.config\.ts/u);
		});

		it('honours createApp({ configFile }) outside a server graph, for programmatic hosts', () => {
			process.argv[1] = path.join(tempDir, 'host.js');
			const otherPath = path.join(tempDir, 'site.config.ts');
			fs.writeFileSync(otherPath, 'export default {}');

			expect(resolveEcoConfigPath({ cwd: tempDir, configFile: 'site.config.ts' })).toBe(otherPath);
		});

		it('takes the emitted config when ECOPAGES_CONFIG_FILE names the source config the graph was built from', () => {
			vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, sourcePath);
			expect(
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir },
					{ dir: path.dirname(emittedPath), cwd: tempDir, sourceConfig: sourcePath },
				),
			).toBe(emittedPath);
		});

		it('takes the emitted config when ECOPAGES_CONFIG_FILE names it through a link to the folder of the graph', () => {
			const releaseDir = path.join(tempDir, 'release');
			fs.renameSync(path.join(tempDir, 'dist'), releaseDir);
			fs.symlinkSync(releaseDir, path.join(tempDir, 'dist'), 'dir');
			const graphDir = path.join(fs.realpathSync(releaseDir), 'server');
			vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, emittedPath);

			expect(
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir },
					{ dir: graphDir, cwd: tempDir, sourceConfig: sourcePath },
				),
			).toBe(path.join(graphDir, 'eco.config.mjs'));
		});

		it('asks for a rebuild, before it looks for the source config, when the graph lacks its emitted config', () => {
			fs.rmSync(emittedPath);
			const recording = createRecordingFileSystem(nodeFs);
			const restore = installFileSystem(recording);
			try {
				expect(() =>
					resolveEcoConfigPathFromServerBundle(
						{ cwd: tempDir, configFile: 'eco.config.ts' },
						{ dir: path.dirname(emittedPath), cwd: tempDir, sourceConfig: sourcePath },
					),
				).toThrow(/dist\/server\/eco\.config\.mjs is missing.*ecopages build/su);
			} finally {
				restore();
			}
			expect(recording.recordedPaths).not.toContain(sourcePath);
		});

		it('fails when ECOPAGES_CONFIG_FILE names another config than the graph was built from', () => {
			const otherPath = path.join(tempDir, 'site.config.ts');
			fs.writeFileSync(otherPath, 'export default {}');
			vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, otherPath);

			expect(() =>
				resolveEcoConfigPathFromServerBundle(
					{ cwd: tempDir },
					{ dir: path.dirname(emittedPath), cwd: tempDir, sourceConfig: sourcePath },
				),
			).toThrow(/ECOPAGES_CONFIG_FILE names .*site\.config\.ts.*eco\.config\.ts/su);
		});
	});
});

describe('resolveUserConfigRootDir', () => {
	it('defaults omitted rootDir to cwd', () => {
		expect(resolveUserConfigRootDir(undefined, '/project')).toBe(path.resolve('/project'));
	});

	it('resolves a relative rootDir against cwd', () => {
		expect(resolveUserConfigRootDir('apps/docs', '/repo')).toBe(path.resolve('/repo', 'apps/docs'));
	});
});

describe('loadEcoPagesConfig', () => {
	let tempDir: string;

	beforeEach(() => {
		tempDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-config-load-')));
		vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, undefined);
	});

	afterEach(() => {
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	it('finalizes user config and preserves absolutePaths.config', async () => {
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(configPath, `export default { rootDir: ${JSON.stringify(tempDir)} };`);

		const appConfig = await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });
		expect(appConfig.absolutePaths.config).toBe(configPath);
		expect(appConfig.rootDir).toBe(tempDir);
	});

	it('replaces the configured output and work directories with the ones it is given', async () => {
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(configPath, `export default { rootDir: ${JSON.stringify(tempDir)}, distDir: 'dist' };`);
		const distDir = path.join(tempDir, 'dist', 'scoped');
		const workDir = path.join(tempDir, '.eco', 'scoped');

		const appConfig = await loadEcoPagesConfig({
			cwd: tempDir,
			configFile: configPath,
			directories: { distDir, workDir },
		});

		expect(appConfig.absolutePaths.distDir).toBe(path.join(distDir, 'client'));
		expect(appConfig.absolutePaths.workDir).toBe(workDir);
	});

	it('records the project files the config imports', async () => {
		const optionsPath = path.join(tempDir, 'options.ts');
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(optionsPath, 'export const options = { a: 1 };\n');
		fs.writeFileSync(
			configPath,
			`import { options } from './options';\nexport default { rootDir: ${JSON.stringify(tempDir)}, options };`,
		);

		const appConfig = await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });

		expect(appConfig.absolutePaths.configModuleFiles.sort()).toEqual([configPath, optionsPath].sort());
	});

	it('caches the config module while its factory creates distinct plugin instances and runtimes', async () => {
		const processorModule = path.toFileUrl(
			path.join(path.dirname(path.fromFileUrl(import.meta.url)), '../plugins/processor.ts'),
		).href;
		const configPath = path.join(tempDir, 'eco.config.ts');
		const logPath = path.join(tempDir, 'config.log');
		const otherRoot = path.join(tempDir, 'other-root');
		fs.mkdirSync(otherRoot);
		fs.writeFileSync(
			configPath,
			[
				"import { appendFileSync } from 'node:fs';",
				`import { Processor } from ${JSON.stringify(processorModule)};`,
				`appendFileSync(${JSON.stringify(logPath)}, 'load\\n');`,
				'class CountingProcessor extends Processor {',
				"  constructor() { super({ name: 'counting' }); }",
				'  getConfiguredRootDir() { return this.context?.rootDir; }',
				`  override plugins() { appendFileSync(${JSON.stringify(logPath)}, 'read\\n'); return []; }`,
				'  async setup() {}',
				'}',
				'export default () => ({ processors: [new CountingProcessor()] });',
			].join('\n'),
		);

		const first = await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });
		const second = await loadEcoPagesConfig({ cwd: otherRoot, configFile: configPath });
		const firstProcessor = first.processors.get('counting') as unknown as {
			getConfiguredRootDir(): string | undefined;
		};
		const secondProcessor = second.processors.get('counting') as unknown as {
			getConfiguredRootDir(): string | undefined;
		};

		expect(second).not.toBe(first);
		expect(second.appRuntime).not.toBe(first.appRuntime);
		expect(secondProcessor).not.toBe(firstProcessor);
		expect(firstProcessor.getConfiguredRootDir()).toBeUndefined();
		expect(secondProcessor.getConfiguredRootDir()).toBeUndefined();
		await Promise.all([
			setupAppRuntimePlugins({ appConfig: first }),
			setupAppRuntimePlugins({ appConfig: second }),
		]);
		expect(firstProcessor.getConfiguredRootDir()).toBe(tempDir);
		expect(secondProcessor.getConfiguredRootDir()).toBe(otherRoot);
		const log = fs.readFileSync(logPath, 'utf8').split('\n');
		expect(log.filter((line) => line === 'load')).toHaveLength(1);
		expect(log.filter((line) => line === 'read')).toHaveLength(2);
	});

	it('rejects reusing mutable plugin instances from an object config for a second app', async () => {
		const processorModule = path.toFileUrl(
			path.join(path.dirname(path.fromFileUrl(import.meta.url)), '../plugins/processor.ts'),
		).href;
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(
			configPath,
			[
				`import { Processor } from ${JSON.stringify(processorModule)};`,
				'class SharedProcessor extends Processor {',
				"  constructor() { super({ name: 'shared' }); }",
				'  async setup() {}',
				'}',
				`export default { rootDir: ${JSON.stringify(tempDir)}, processors: [new SharedProcessor()] };`,
			].join('\n'),
		);

		await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });
		await expect(loadEcoPagesConfig({ cwd: tempDir, configFile: configPath })).rejects.toThrow(
			/reused plugin instances for another app.*defineConfig\(\(\) =>/,
		);
	});

	it('rejects a config factory that reuses a plugin instance across fresh config objects', async () => {
		const processorModule = path.toFileUrl(
			path.join(path.dirname(path.fromFileUrl(import.meta.url)), '../plugins/processor.ts'),
		).href;
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(
			configPath,
			[
				`import { Processor } from ${JSON.stringify(processorModule)};`,
				'class SharedProcessor extends Processor {',
				"  constructor() { super({ name: 'shared' }); }",
				'  async setup() {}',
				'}',
				'const processor = new SharedProcessor();',
				'export default () => ({ processors: [processor] });',
			].join('\n'),
		);

		await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });
		await expect(loadEcoPagesConfig({ cwd: tempDir, configFile: configPath })).rejects.toThrow(
			/reused plugin instances for another app.*defineConfig\(\(\) =>/,
		);
	});

	it('defaults omitted rootDir to the loader cwd', async () => {
		const configDir = path.join(tempDir, 'config');
		const configPath = path.join(configDir, 'eco.config.ts');
		fs.mkdirSync(configDir, { recursive: true });
		fs.writeFileSync(configPath, 'export default {};');

		const appConfig = await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });
		expect(appConfig.rootDir).toBe(tempDir);
	});

	it('defaults omitted rootDir from cwd when loading an emitted config', async () => {
		const configDir = path.join(tempDir, 'dist', 'server');
		const configPath = path.join(configDir, 'eco.config.mjs');
		fs.mkdirSync(configDir, { recursive: true });
		fs.writeFileSync(configPath, 'export default {};\n');

		const appConfig = await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });
		expect(appConfig.rootDir).toBe(tempDir);
	});

	it('loads an emitted config against the directory that contains dist/ even when cwd differs', async () => {
		const configDir = path.join(tempDir, 'dist', 'server');
		const configPath = path.join(configDir, 'eco.config.mjs');
		const otherCwd = path.join(tempDir, 'elsewhere');
		fs.mkdirSync(configDir, { recursive: true });
		fs.mkdirSync(otherCwd, { recursive: true });
		fs.writeFileSync(configPath, `export default { rootDir: ${JSON.stringify(configDir)} };\n`);

		const appConfig = await loadEcoPagesConfig({ cwd: otherCwd, configFile: configPath });
		expect(appConfig.rootDir).toBe(tempDir);
	});

	it('loads an emitted config when distDir is nested and cwd differs', async () => {
		const configDir = path.join(tempDir, 'build', 'web', 'server');
		const configPath = path.join(configDir, 'eco.config.mjs');
		const otherCwd = path.join(tempDir, 'elsewhere');
		fs.mkdirSync(configDir, { recursive: true });
		fs.mkdirSync(otherCwd, { recursive: true });
		fs.writeFileSync(
			configPath,
			`export default { rootDir: ${JSON.stringify(configDir)}, distDir: 'build/web' };\n`,
		);

		const appConfig = await loadEcoPagesConfig({ cwd: otherCwd, configFile: configPath });
		expect(appConfig.rootDir).toBe(tempDir);
		expect(appConfig.distDir).toBe('build/web');
	});

	it('loads an emitted config when distDir is a dotted relative nested path and cwd differs', async () => {
		const configDir = path.join(tempDir, 'build', 'web', 'server');
		const configPath = path.join(configDir, 'eco.config.mjs');
		const otherCwd = path.join(tempDir, 'elsewhere');
		fs.mkdirSync(configDir, { recursive: true });
		fs.mkdirSync(otherCwd, { recursive: true });
		fs.writeFileSync(
			configPath,
			`export default { rootDir: ${JSON.stringify(configDir)}, distDir: './build/web' };\n`,
		);

		const appConfig = await loadEcoPagesConfig({ cwd: otherCwd, configFile: configPath });
		expect(appConfig.rootDir).toBe(tempDir);
	});

	it('rejects an invalid rootDir value when provided', async () => {
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(configPath, 'export default { rootDir: 42 };');

		await expect(loadEcoPagesConfig({ cwd: tempDir, configFile: configPath })).rejects.toThrow(
			/must set rootDir to a non-empty string/,
		);
	});

	it('caches omitted-root configs separately per loader cwd', async () => {
		const configPath = path.join(tempDir, 'eco.config.ts');
		const cwdA = path.join(tempDir, 'a');
		const cwdB = path.join(tempDir, 'b');
		fs.mkdirSync(cwdA);
		fs.mkdirSync(cwdB);
		fs.writeFileSync(configPath, 'export default {};');

		const configA = await loadEcoPagesConfig({ cwd: cwdA, configFile: configPath });
		const configB = await loadEcoPagesConfig({ cwd: cwdB, configFile: configPath });

		expect(configA.rootDir).toBe(cwdA);
		expect(configB.rootDir).toBe(cwdB);
		expect(configA).not.toBe(configB);
	});

	it('finalizes distinct configs for concurrent loads of one config module', async () => {
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(configPath, `export default { rootDir: ${JSON.stringify(tempDir)} };`);

		const [first, second] = await Promise.all([
			loadEcoPagesConfig({ cwd: tempDir, configFile: configPath }),
			loadEcoPagesConfig({ cwd: tempDir, configFile: configPath }),
		]);

		expect(first).not.toBe(second);
		expect(first.appRuntime).not.toBe(second.appRuntime);
	});

	it('finalizeEcoPagesConfig produces distinct configs for distinct userConfig objects', async () => {
		const configA = await finalizeEcoPagesConfig(defineConfig({ rootDir: tempDir, baseUrl: 'http://a.com' }));
		const configB = await finalizeEcoPagesConfig(defineConfig({ rootDir: tempDir, baseUrl: 'http://b.com' }));

		expect(configA.baseUrl).toBe('http://a.com');
		expect(configB.baseUrl).toBe('http://b.com');
		expect(configA).not.toBe(configB);
	});

	it('matches disk eco.config.ts via createFixtureAppConfig configFile', async () => {
		const { createFixtureAppConfig } = await import('../../__fixtures__/app/test-app-config.ts');
		const { createFixtureUserConfig, fixtureRootDir } =
			await import('../../__fixtures__/app/fixture-user-config.ts');

		const fromDisk = await createFixtureAppConfig({ configFile: 'eco.config.ts' });
		const inMemory = await createFixtureAppConfig();

		expect(fromDisk.rootDir).toBe(fixtureRootDir);
		expect(inMemory.integrations).toHaveLength(fromDisk.integrations.length);
		expect(createFixtureUserConfig().rootDir).toBe(fromDisk.rootDir);
	});

	it('loads user config module from disk', async () => {
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(configPath, `export default { rootDir: ${JSON.stringify(tempDir)} };`);

		const loaded = await loadEcoPagesUserConfig({ cwd: tempDir, configFile: configPath });
		expect(loaded.config.rootDir).toBe(tempDir);
		expect(loaded.configFilePath).toBe(configPath);
	});

	it('rejects an eco.config.ts that exports a finalized app config', async () => {
		const configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(
			configPath,
			`export default { rootDir: ${JSON.stringify(tempDir)}, processors: new Map(), templatesExt: ['.ts'] };`,
		);

		await expect(loadEcoPagesConfig({ cwd: tempDir, configFile: configPath })).rejects.toThrow(
			`already finalized app config from ${configPath}`,
		);
	});
});

describe('loadEcoPagesConfigFromServerGraph', () => {
	let tempDir: string;
	let configPath: string;
	let graphDir: string;

	beforeEach(() => {
		tempDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-config-graph-')));
		vi.stubEnv(ECOPAGES_CONFIG_FILE_ENV, undefined);
		configPath = path.join(tempDir, 'eco.config.ts');
		fs.writeFileSync(configPath, `export default { rootDir: ${JSON.stringify(tempDir)} };`);
		graphDir = path.join(tempDir, 'dist/server');
		fs.mkdirSync(graphDir, { recursive: true });
		fs.writeFileSync(
			path.join(graphDir, 'eco.config.mjs'),
			`export default { rootDir: ${JSON.stringify(tempDir)} };`,
		);
	});

	afterEach(() => {
		takePreparedServerGraphApp(graphDir);
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	async function prepareBuild() {
		const prepared = await loadEcoPagesConfig({ cwd: tempDir, configFile: configPath });
		registerPreparedServerGraphApp(graphDir, prepared, {});
		return prepared;
	}

	it('fails under ecopages build, asking to set it in the config file, for directories that move distDir', async () => {
		await prepareBuild();

		await expect(
			loadEcoPagesConfigFromServerGraph(
				{ url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig: configPath },
				{ cwd: tempDir, directories: { distDir: 'out', workDir: '.eco' } },
			),
		).rejects.toThrow(
			/loadEcoPagesConfig\(\{ directories \}\) sets distDir to .*out.*eco\.config\.ts.*Set distDir in eco\.config\.ts/su,
		);
	});

	it('fails under ecopages build for directories that move workDir', async () => {
		await prepareBuild();

		await expect(
			loadEcoPagesConfigFromServerGraph(
				{ url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig: configPath },
				{ cwd: tempDir, directories: { distDir: 'dist', workDir: '.work' } },
			),
		).rejects.toThrow(/sets workDir to .*\.work.*Set workDir in eco\.config\.ts/su);
	});

	it('returns the app ecopages build prepared for directories the config file sets', async () => {
		const prepared = await prepareBuild();

		const appConfig = await loadEcoPagesConfigFromServerGraph(
			{ url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig: configPath },
			{ cwd: tempDir, directories: { distDir: path.join(tempDir, 'dist'), workDir: '.eco' } },
		);

		expect(appConfig).toBe(prepared);
	});

	it('applies the work directory when no build prepared the app, as for a host outside the CLI', async () => {
		const appConfig = await loadEcoPagesConfigFromServerGraph(
			{ url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig: configPath },
			{ cwd: tempDir, directories: { distDir: 'dist', workDir: '.work' } },
		);

		expect(appConfig.absolutePaths.distDir).toBe(path.join(tempDir, 'dist/client'));
		expect(appConfig.absolutePaths.workDir).toBe(path.join(tempDir, '.work'));
	});

	it('fails for directories that name another output than the bundle the graph runs from', async () => {
		await expect(
			loadEcoPagesConfigFromServerGraph(
				{ url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig: configPath },
				{ cwd: tempDir, directories: { distDir: 'out', workDir: '.work' } },
			),
		).rejects.toThrow(/sets distDir to .*out, but the server graph in .* runs from its own build output .*dist/su);
	});

	/**
	 * @remarks
	 * The graph's folder is `releases/v1/server`, as Node names it through `dist -> releases/v1`, and the process works
	 * in another folder. The build's working directory resolves from the graph, so the relative `configFile` names the
	 * source config, the root is `releases`, and the output is the bundle, not `releases/dist`.
	 */
	it('lays the app out from the bundle the graph runs from, whatever the working directory and the links to it', async () => {
		const bundle = path.join(tempDir, 'releases/v1');
		const releaseGraph = path.join(bundle, 'server');
		fs.mkdirSync(releaseGraph, { recursive: true });
		fs.writeFileSync(path.join(releaseGraph, 'eco.config.mjs'), 'export default {};');
		fs.writeFileSync(
			path.join(releaseGraph, 'manifest.json'),
			JSON.stringify({ serverEntry: 'app.mjs', emittedConfigModule: 'eco.config.mjs' }),
		);
		const elsewhere = path.join(tempDir, 'elsewhere');
		fs.mkdirSync(elsewhere);

		const appConfig = await loadEcoPagesConfigFromServerGraph(
			{ url: path.toFileUrl(releaseGraph).href, cwd: '../..', sourceConfig: '../../src/eco.config.ts' },
			{ cwd: elsewhere, configFile: 'src/eco.config.ts' },
		);

		expect(appConfig.rootDir).toBe(path.join(tempDir, 'releases'));
		expect(appConfig.absolutePaths.distDir).toBe(path.join(bundle, 'client'));
		expect(appConfig.absolutePaths.config).toBe(path.join(releaseGraph, 'eco.config.mjs'));
	});

	it('imports no config the deploy manifest names through a link out of the bundle', async () => {
		const outside = path.join(tempDir, 'outside.mjs');
		fs.writeFileSync(outside, "throw new Error('imported the config outside the bundle');");
		fs.rmSync(path.join(graphDir, 'eco.config.mjs'));
		fs.symlinkSync('../../outside.mjs', path.join(graphDir, 'eco.config.mjs'));
		fs.writeFileSync(
			path.join(graphDir, 'manifest.json'),
			JSON.stringify({ serverEntry: 'app.mjs', emittedConfigModule: 'eco.config.mjs' }),
		);

		await expect(
			loadEcoPagesConfigFromServerGraph(
				{ url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig: configPath },
				{ cwd: tempDir },
			),
		).rejects.toThrow(/emitted config .*dist\/server\/eco\.config\.mjs links outside .*dist\./su);
	});
});

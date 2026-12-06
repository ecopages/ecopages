import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineConfig } from './define-config.ts';
import { finalizeEcoPagesConfig } from './assembly/finalize-config.ts';
import { loadEcoPagesConfig, loadEcoPagesUserConfig } from './load-eco-config.ts';
import { setupAppRuntimePlugins } from '../build/app-build-manifest-runtime.ts';
import { ECOPAGES_CONFIG_FILE_ENV, resolveEcoConfigPath, resolveUserConfigRootDir } from './resolve-eco-config-path.ts';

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

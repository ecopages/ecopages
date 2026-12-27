import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { hashBrowserAssetBytes } from '../../../hashed-browser-asset.ts';
import { FileScriptProcessor } from './file-script.processor';
import { BrowserBundleService } from '../../../browser-bundle.service.ts';
import type { EcoPagesAppConfig, IHmrManager } from '../../../../config/internal-types';
import type { BundleProfile, ResolvedFileScriptAsset } from '../../assets.types';
import type { EcoBuildPlugin } from '../../../../build/contracts/build-types.ts';
import { createBuildFailure, createBuildSuccess } from '../../../../__fixtures__/build/build-result.ts';
import { createSourceKeysRuntime } from '../../../../__fixtures__/runtime/source-keys-runtime.ts';

/** The source key of a file of the test app, as the asset processing service sets it before a Processor runs. */
const keyOf = (file: string) => path.relative('/test/project', file);

const originalReadFileSync = fileSystem.readFileSync;
const originalCopyFile = fileSystem.copyFile;
const originalExists = fileSystem.exists;
const originalWrite = fileSystem.write;
const originalEnsureDir = fileSystem.ensureDir;

/** The plugin of each bundle profile of the `test` Integration, by profile id. */
const profilePlugins: Record<string, EcoBuildPlugin> = {
	custom: { name: 'custom-plugin', setup() {} },
	'island-a': { name: 'island-a-plugin', setup: () => {} },
	'island-b': { name: 'island-b-plugin', setup: () => {} },
};

const createMockConfig = (): EcoPagesAppConfig =>
	({
		rootDir: '/test/project',
		srcDir: 'src',
		distDir: '.eco/public',
		absolutePaths: {
			distDir: '/test/project/.eco/public',
			srcDir: '/test/project/src',
		},
		processors: new Map(),
		loaders: new Map(),
		integrations: [{ name: 'test', bundleProfiles: (profile: BundleProfile) => [profilePlugins[profile.id]] }],
		appRuntime: createSourceKeysRuntime('/test/project'),
	}) as unknown as EcoPagesAppConfig;

describe('FileScriptProcessor', () => {
	let activeHmrManager: IHmrManager | undefined;
	let readFileSyncMock: any;
	let copyFileMock: any;
	let existsMock: any;
	let writeMock: any;
	let ensureDirMock: any;

	beforeEach(() => {
		activeHmrManager = undefined;
		readFileSyncMock = vi.fn(() => 'console.log("test");');
		copyFileMock = vi.fn(() => {});
		existsMock = vi.fn(() => false);
		writeMock = vi.fn(() => {});
		ensureDirMock = vi.fn(() => {});
		fileSystem.readFileSync = readFileSyncMock;
		fileSystem.copyFile = copyFileMock;
		fileSystem.exists = existsMock;
		fileSystem.write = writeMock;
		fileSystem.ensureDir = ensureDirMock;
		vi.stubEnv('NODE_ENV', 'production');
	});

	afterEach(() => {
		fileSystem.readFileSync = originalReadFileSync;
		fileSystem.copyFile = originalCopyFile;
		fileSystem.exists = originalExists;
		fileSystem.write = originalWrite;
		fileSystem.ensureDir = originalEnsureDir;
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	function createProcessor(): FileScriptProcessor {
		return new FileScriptProcessor({
			appConfig: createMockConfig(),
			getHmrManager: () => activeHmrManager,
		});
	}

	describe('process', () => {
		test('registers a script on every render, so a re-render waits for the graph to hold its closure', async () => {
			const processor = createProcessor();
			const scriptPath = '/test/project/src/script.ts';
			const registerScriptEntrypoint = vi.fn(async () => ({
				outputUrl: '/assets/__eco_dev__/script.js',
				outputPath: scriptPath,
			}));
			activeHmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint,
			} as unknown as IHmrManager;
			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: scriptPath,
				sourceKey: keyOf(scriptPath),
				inline: false,
			};

			await processor.process(dep);
			const result = await processor.process(dep);

			expect(registerScriptEntrypoint).toHaveBeenCalledTimes(2);
			expect(result.srcUrl).toBe('/assets/__eco_dev__/script.js');
			expect(result.filepath).toBe(path.resolve(scriptPath));
		});

		test('keeps the grouped bundle and the preload flag of a script it serves at its dev transform URL', async () => {
			const processor = createProcessor();
			activeHmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint: vi.fn(async () => ({
					outputUrl: '/assets/__eco_dev__/lazy.js',
					outputPath: '/test/project/src/lazy.ts',
				})),
			} as unknown as IHmrManager;
			const groupedBundle = { id: 'ecopages-app-browser-client', entryName: 'lazy-a' };

			const [result] = await processor.processGrouped([
				{
					kind: 'script',
					source: 'file',
					filepath: '/test/project/src/lazy.ts',
					sourceKey: keyOf('/test/project/src/lazy.ts'),
					groupedBundle,
					excludeFromHtml: true,
					preload: true,
					attributes: { 'data-eco-lazy-key': 'lazy:1' },
				},
			]);

			expect(result).toMatchObject({
				srcUrl: '/assets/__eco_dev__/lazy.js',
				groupedBundle,
				excludeFromHtml: true,
				preload: true,
				attributes: { 'data-eco-lazy-key': 'lazy:1' },
			});
		});

		test('registers a file that declares the page role as a page alone, so it never becomes a Browser Script', async () => {
			const processor = createProcessor();
			const registerEntrypoint = vi.fn(async () => '/assets/__eco_dev__/components/island.tsx');
			const registerScriptEntrypoint = vi.fn();
			activeHmrManager = {
				isEnabled: () => true,
				registerEntrypoint,
				registerScriptEntrypoint,
			} as unknown as IHmrManager;
			const filepath = '/test/project/src/components/island.tsx';

			const result = await processor.process({
				kind: 'script',
				source: 'file',
				filepath,
				sourceKey: keyOf(filepath),
				hmrRole: 'page',
			});

			expect(registerEntrypoint).toHaveBeenCalledWith(filepath);
			expect(registerScriptEntrypoint).not.toHaveBeenCalled();
			expect(result).toMatchObject({
				srcUrl: '/assets/__eco_dev__/components/island.tsx',
				filepath: path.resolve(filepath),
			});
		});

		test('serves a Page module at the URL the modules that import it use, so one file is one module instance', async () => {
			const processor = createProcessor();
			const resolveModuleUrl = vi.fn(async () => '/assets/__eco_dev__/pages/index.js?v=abc');
			activeHmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint: vi.fn(async () => ({
					outputUrl: '/assets/__eco_dev__/pages/index.js',
					outputPath: '/test/project/src/pages/index.tsx',
				})),
				resolveModuleUrl,
			} as unknown as IHmrManager;

			const result = await processor.process({
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/pages/index.tsx',
				sourceKey: keyOf('/test/project/src/pages/index.tsx'),
				packageRole: 'page-module',
			});

			expect(resolveModuleUrl).toHaveBeenCalledWith(
				'/test/project/src/pages/index.tsx',
				'/test/project/src/pages/index.tsx',
			);
			expect(result.srcUrl).toBe('/assets/__eco_dev__/pages/index.js?v=abc');
		});

		test('should register stale on-disk HMR artifacts that are not yet watched', async () => {
			const processor = createProcessor();
			const registerScriptEntrypoint = vi.fn(async () => '/assets/__eco_dev__/script.js');
			const scriptPath = '/test/project/src/script.ts';
			const HmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint,
				getWatchedFiles: () => new Map(),
			} as unknown as IHmrManager;
			activeHmrManager = HmrManager;

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: scriptPath,
				sourceKey: keyOf(scriptPath),
				inline: false,
			};

			await processor.process(dep);

			expect(registerScriptEntrypoint).toHaveBeenCalledWith(scriptPath);
		});

		test('should delegate to HMR manager when enabled and not inline and preserve excludeFromHtml', async () => {
			const processor = createProcessor();
			const HmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint: vi.fn(async () => ({
					sourcePath: '/test/project/src/script.ts',
					outputUrl: '/assets/__eco_dev__/script.js',
					outputPath: '/test/project/src/script.ts',
				})),
			} as unknown as IHmrManager;
			activeHmrManager = HmrManager;

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/script.ts',
				sourceKey: keyOf('/test/project/src/script.ts'),
				inline: false,
				excludeFromHtml: true,
			};

			const result = await processor.process(dep);

			expect(HmrManager.registerScriptEntrypoint).toHaveBeenCalledWith('/test/project/src/script.ts');
			expect(result.srcUrl).toBe('/assets/__eco_dev__/script.js');
			expect(result.filepath).toBe(path.resolve('/test/project/src/script.ts'));
			expect(result.inline).toBe(false);
			expect(result.excludeFromHtml).toBe(true);
		});

		test('should preserve excludeFromHtml: false when delegating to HMR manager', async () => {
			const processor = createProcessor();
			const HmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint: vi.fn(async () => ({
					sourcePath: '/test/project/src/script.ts',
					outputUrl: '/assets/__eco_dev__/script.js',
					outputPath: '/test/project/src/script.ts',
				})),
			} as unknown as IHmrManager;
			activeHmrManager = HmrManager;

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/script.ts',
				sourceKey: keyOf('/test/project/src/script.ts'),
				inline: false,
				excludeFromHtml: false,
			};

			const result = await processor.process(dep);

			expect(HmrManager.registerScriptEntrypoint).toHaveBeenCalledWith('/test/project/src/script.ts');
			expect(result.srcUrl).toBe('/assets/__eco_dev__/script.js');
			expect(result.inline).toBe(false);
			expect(result.excludeFromHtml).toBe(false);
		});

		test('should propagate HMR registration failures instead of falling back to static assets', async () => {
			const processor = createProcessor();
			const HmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint: vi.fn(async () => {
					throw new Error('[HMR] Failed to register script entrypoint');
				}),
			} as unknown as IHmrManager;
			activeHmrManager = HmrManager;

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/script.ts',
				sourceKey: keyOf('/test/project/src/script.ts'),
				inline: false,
			};

			await expect(processor.process(dep)).rejects.toThrow(/Failed to register script entrypoint/);
		});

		test('should not use HMR when inline is true', async () => {
			const processor = createProcessor();
			const HmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint: vi.fn(async () => '/hmr/script.js'),
			} as unknown as IHmrManager;
			activeHmrManager = HmrManager;

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/script.ts',
				sourceKey: keyOf('/test/project/src/script.ts'),
				inline: true,
				bundle: false,
			};

			const result = await processor.process(dep);

			expect(HmrManager.registerScriptEntrypoint).not.toHaveBeenCalled();
			expect(result.inline).toBe(true);
			expect(result.content).toBeDefined();
		});

		test('should write a bundle: false script under a hash of its bytes even when HMR is enabled', async () => {
			const processor = createProcessor();
			const HmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint: vi.fn(),
			} as unknown as IHmrManager;
			activeHmrManager = HmrManager;

			const result = await processor.process({
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/vendor/jquery.js',
				sourceKey: keyOf('/test/project/src/vendor/jquery.js'),
				bundle: false,
				inline: false,
			});

			expect(HmrManager.registerScriptEntrypoint).not.toHaveBeenCalled();
			expect(copyFileMock).not.toHaveBeenCalled();
			expect(result.filepath).toBe(
				`/test/project/.eco/public/assets/${hashBrowserAssetBytes('console.log("test");')}.js`,
			);
			expect(result.inline).toBe(false);
		});

		test('should compile a classic script itself, outside the ES-module HMR pipeline', async () => {
			const processor = createProcessor();
			const HmrManager = {
				isEnabled: () => true,
				registerScriptEntrypoint: vi.fn(),
			} as unknown as IHmrManager;
			activeHmrManager = HmrManager;
			readFileSyncMock.mockReturnValue('function greet(name: string): string { return name; }');
			const write = vi.spyOn(fileSystem, 'write').mockImplementation(() => {});

			const result = await processor.process({
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/pages/classic.ts',
				sourceKey: keyOf('/test/project/src/pages/classic.ts'),
				inline: false,
				classic: true,
			});

			expect(HmrManager.registerScriptEntrypoint).not.toHaveBeenCalled();
			expect(result.filepath).toMatch(/pages\/classic\.js$/);
			expect(write).toHaveBeenCalledWith(result.filepath, expect.stringContaining('function greet('));
		});

		test('should reject a classic script that cannot be one, whoever sets classic', async () => {
			const processor = createProcessor();
			readFileSyncMock.mockReturnValue('const node = <div />;');

			await expect(
				processor.process({
					kind: 'script',
					source: 'file',
					filepath: '/test/project/src/w.tsx',
					sourceKey: keyOf('/test/project/src/w.tsx'),
					classic: true,
				}),
			).rejects.toThrow('/test/project/src/w.tsx cannot be used as a classic script: it is JSX.');
		});

		test('should reject a second classic script source that is emitted to the same output', async () => {
			const processor = createProcessor();
			readFileSyncMock.mockReturnValue('var ready = true;');
			existsMock.mockReturnValue(true);
			const classic = (filepath: string) =>
				processor.process({
					kind: 'script',
					source: 'file',
					filepath,
					sourceKey: keyOf(filepath),
					classic: true,
				});

			const first = await classic('/test/project/src/pages/a.ts');
			expect(first.filepath).toMatch(/pages\/a\.js$/);
			await expect(classic('/test/project/src/pages/a.js')).rejects.toThrow(
				`/test/project/src/pages/a.js and /test/project/src/pages/a.ts are both emitted as ${first.filepath}. Rename one of them.`,
			);
			await expect(classic('/test/project/src/pages/a.ts')).resolves.toEqual(first);
		});

		test.each([{ bundle: false }, { classic: true }, { bundle: false, inline: true }])(
			'should refuse a denied file delivered with %o',
			async (delivery) => {
				await expect(
					createProcessor().process({
						kind: 'script',
						source: 'file',
						filepath: '/test/project/src/.env.js',
						sourceKey: keyOf('/test/project/src/.env.js'),
						...delivery,
					}),
				).rejects.toThrow('a page loads src/.env.js');
				expect(readFileSyncMock).not.toHaveBeenCalled();
			},
		);

		test('should write a bundle: false script under a hash of its bytes', async () => {
			const processor = createProcessor();

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/scripts/app.js',
				sourceKey: keyOf('/test/project/src/scripts/app.js'),
				bundle: false,
				inline: false,
			};

			const result = await processor.process(dep);

			expect(copyFileMock).not.toHaveBeenCalled();
			expect(result.filepath).toBe(
				`/test/project/.eco/public/assets/${hashBrowserAssetBytes('console.log("test");')}.js`,
			);
			expect(result.kind).toBe('script');
			expect(result.inline).toBe(false);
		});

		test('should return consistent result when called multiple times with same file', async () => {
			const processor = createProcessor();

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/scripts/cached.js',
				sourceKey: keyOf('/test/project/src/scripts/cached.js'),
				bundle: false,
				inline: false,
			};

			const result1 = await processor.process(dep);
			const result2 = await processor.process(dep);

			expect(result1).toEqual(result2);
		});

		test('should include content when inline is true and bundle is false', async () => {
			const processor = createProcessor();

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/inline.js',
				sourceKey: keyOf('/test/project/src/inline.js'),
				bundle: false,
				inline: true,
			};

			const result = await processor.process(dep);

			expect(result.inline).toBe(true);
			expect(result.content).toBe('console.log("test");');
			expect(result.filepath).toBeUndefined();
		});

		test('should preserve attributes from dependency', async () => {
			const processor = createProcessor();

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/script.js',
				sourceKey: keyOf('/test/project/src/script.js'),
				bundle: false,
				attributes: { defer: 'true', 'data-custom': 'value' },
			};

			const result = await processor.process(dep);

			expect(result.attributes).toEqual({ defer: 'true', 'data-custom': 'value' });
		});

		test('should preserve position from dependency', async () => {
			const processor = createProcessor();

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/script.js',
				sourceKey: keyOf('/test/project/src/script.js'),
				bundle: false,
				position: 'head',
			};

			const result = await processor.process(dep);

			expect(result.position).toBe('head');
		});

		test("bundles with the plugins of the script's bundle profile", async () => {
			const processor = createProcessor();
			const bundleSpy = vi.spyOn(BrowserBundleService.prototype, 'bundle').mockResolvedValue(
				createBuildSuccess({
					outputs: [{ path: '/test/project/.eco/public/assets/script.js' }],
					entryOutputs: { '/test/project/src/script.tsx': '/test/project/.eco/public/assets/script.js' },
				}),
			);

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/script.tsx',
				sourceKey: keyOf('/test/project/src/script.tsx'),
				bundle: true,
				bundleOptions: { profile: { integration: 'test', id: 'custom' } },
			};

			await processor.process(dep);

			expect(bundleSpy.mock.calls[0]?.[0].plugins).toEqual([profilePlugins.custom]);
		});

		test('should bundle nested source files into dist assets subdirectories', async () => {
			const processor = createProcessor();
			const bundleScriptSpy = vi
				.spyOn(processor as never as { bundleScript: (typeof processor)['bundleScript'] }, 'bundleScript')
				.mockResolvedValue({ filepath: '/tmp/out.js', inputPaths: [] });

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/pages/index.tsx',
				sourceKey: keyOf('/test/project/src/pages/index.tsx'),
				bundle: true,
			};

			await processor.process(dep);

			const buildArgs = bundleScriptSpy.mock.calls[0]?.[0] as { outdir?: string };
			expect(buildArgs.outdir).toBe('/test/project/.eco/public/assets/pages');
		});

		test('carries build inputs and the entry module closure onto the processed asset', async () => {
			const entrypoint = path.resolve('/test/project/src/pages/index.tsx');
			const helper = path.resolve('/test/project/src/lib/posts.ts');
			const pluginInput = path.resolve('/test/project/data/posts.json');
			vi.spyOn(BrowserBundleService.prototype, 'bundle').mockResolvedValue(
				createBuildSuccess({
					outputs: [{ path: '/tmp/index.js' }],
					entryOutputs: { [entrypoint]: '/tmp/index.js' },
					dependencyGraph: {
						entrypoints: {
							[entrypoint]: [entrypoint, helper, pluginInput],
						},
					},
				}),
			);
			const processor = createProcessor();

			const result = await processor.process({
				kind: 'script',
				source: 'file',
				filepath: entrypoint,
				sourceKey: keyOf(entrypoint),
				bundle: true,
			});

			expect(result.bundledSourceKeys).toEqual([entrypoint, helper, pluginInput].map(keyOf));
		});

		test('fails an inline script whose import starts a worker, naming both files', async () => {
			const entrypoint = path.resolve('/test/project/src/inline.ts');
			const starter = path.resolve('/test/project/src/start-worker.ts');
			vi.spyOn(BrowserBundleService.prototype, 'bundle').mockResolvedValue(
				createBuildSuccess({
					outputs: [{ path: '/tmp/inline.js' }],
					entryOutputs: { [entrypoint]: '/tmp/inline.js' },
					dependencyGraph: { entrypoints: { [entrypoint]: [entrypoint, starter] } },
				}),
			);
			existsMock.mockReturnValue(true);
			readFileSyncMock.mockImplementation((filePath: string) =>
				filePath === starter
					? "new Worker(new URL('./echo.worker.ts', import.meta.url), { type: 'module' });"
					: "import './start-worker.ts';",
			);

			await expect(
				createProcessor().process({
					kind: 'script',
					source: 'file',
					filepath: entrypoint,
					sourceKey: keyOf(entrypoint),
					bundle: true,
					inline: true,
				}),
			).rejects.toThrow(`${entrypoint} is inline, but ${starter} starts new Worker(new URL("./echo.worker.ts"`);
		});

		test('throws the formatted logs of a failed bundle, with plugin and file', async () => {
			const entrypoint = '/test/project/src/pages/index.tsx';
			vi.spyOn(BrowserBundleService.prototype, 'bundle').mockResolvedValue(
				createBuildFailure([{ message: 'no loader', plugin: 'eco-loader', id: entrypoint }]),
			);
			const processor = createProcessor();

			await expect(
				processor.process({
					kind: 'script',
					source: 'file',
					filepath: entrypoint,
					sourceKey: keyOf(entrypoint),
					bundle: true,
				}),
			).rejects.toThrow(`Could not bundle ${entrypoint}:\n[eco-loader] ${entrypoint}: no loader`);
		});

		test('uses the output the build recorded for the entry, not another emitted file', async () => {
			const entrypoint = '/test/project/src/pages/index.tsx';
			vi.spyOn(BrowserBundleService.prototype, 'bundle').mockResolvedValue(
				createBuildSuccess({
					outputs: [{ path: '/tmp/chunk-1.js' }, { path: '/tmp/index-abc123.js' }],
					entryOutputs: { [entrypoint]: '/tmp/index-abc123.js' },
				}),
			);
			const processor = createProcessor();

			const result = await processor.process({
				kind: 'script',
				source: 'file',
				filepath: entrypoint,
				sourceKey: keyOf(entrypoint),
				bundle: true,
			});

			expect(result.filepath).toBe('/tmp/index-abc123.js');
		});

		test('should disable splitting for page-owned script bundles by default', async () => {
			const processor = createProcessor();
			const bundleScriptSpy = vi
				.spyOn(processor as never as { bundleScript: (typeof processor)['bundleScript'] }, 'bundleScript')
				.mockResolvedValue({ filepath: '/tmp/out.js', inputPaths: [] });

			const dep: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/pages/index.tsx',
				sourceKey: keyOf('/test/project/src/pages/index.tsx'),
				bundle: true,
				packageRole: 'page-script',
			};

			await processor.process(dep);

			const buildArgs = bundleScriptSpy.mock.calls[0]?.[0] as { splitting?: boolean };
			expect(buildArgs.splitting).toBe(false);
		});

		test('should return updated attributes when cached asset is retrieved with different attributes', async () => {
			const processor = createProcessor();

			const depWithDefer: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/cached-attrs.js',
				sourceKey: keyOf('/test/project/src/cached-attrs.js'),
				bundle: false,
				attributes: { defer: '' },
				position: 'head',
			};

			const depWithAsync: ResolvedFileScriptAsset = {
				kind: 'script',
				source: 'file',
				filepath: '/test/project/src/cached-attrs.js',
				sourceKey: keyOf('/test/project/src/cached-attrs.js'),
				bundle: false,
				attributes: { async: '' },
				position: 'body',
			};

			const result1 = await processor.process(depWithDefer);
			const result2 = await processor.process(depWithAsync);

			expect(result1.attributes).toEqual({ defer: '' });
			expect(result1.position).toBe('head');
			expect(result2.attributes).toEqual({ async: '' });
			expect(result2.position).toBe('body');
		});
	});

	describe('processGrouped', () => {
		test('combines bundle options from every grouped entry', async () => {
			const processor = createProcessor();
			const bundleGroupedEntriesSpy = vi
				.spyOn(BrowserBundleService.prototype, 'bundleGroupedEntries')
				.mockImplementation(async (entries) => {
					const entryOutputs = Object.fromEntries(
						entries.map((entry) => [
							entry.entrypoint,
							`/test/project/.eco/public/assets/${entry.entryName}-hash.js`,
						]),
					);
					return createBuildSuccess({
						outputs: Object.values(entryOutputs).map((path) => ({ path })),
						entryOutputs,
					});
				});

			await processor.processGrouped([
				{
					kind: 'script',
					source: 'file',
					filepath: '/test/project/src/islands/a.tsx',
					sourceKey: keyOf('/test/project/src/islands/a.tsx'),
					groupedBundle: { id: 'ecopages-app-browser-client', entryName: 'island-a' },
					bundleOptions: {
						external: ['island-a-external'],
						define: { __ISLAND_A__: 'true' },
						profile: { integration: 'test', id: 'island-a' },
					},
				},
				{
					kind: 'script',
					source: 'file',
					filepath: '/test/project/src/islands/b.tsx',
					sourceKey: keyOf('/test/project/src/islands/b.tsx'),
					groupedBundle: { id: 'ecopages-app-browser-client', entryName: 'island-b' },
					bundleOptions: {
						external: ['island-b-external'],
						define: { __ISLAND_B__: 'true' },
						profile: { integration: 'test', id: 'island-b' },
						splitting: false,
					},
				},
			]);

			const groupedOptions = bundleGroupedEntriesSpy.mock.calls[0]?.[1];
			expect(groupedOptions?.external).toEqual(['island-a-external', 'island-b-external']);
			expect(groupedOptions?.define).toEqual({ __ISLAND_A__: 'true', __ISLAND_B__: 'true' });
			expect(groupedOptions?.plugins).toEqual([profilePlugins['island-a'], profilePlugins['island-b']]);
			expect(groupedOptions?.splitting).toBe(false);
		});

		test('rejects two grouped entries of one name before bundling, naming both files', async () => {
			const processor = createProcessor();
			const bundleGroupedEntriesSpy = vi.spyOn(BrowserBundleService.prototype, 'bundleGroupedEntries');
			const entry = (file: string) => ({
				kind: 'script' as const,
				source: 'file' as const,
				filepath: `/test/project/src/islands/${file}`,
				sourceKey: keyOf(`/test/project/src/islands/${file}`),
				groupedBundle: { id: 'ecopages-app-browser-client', entryName: 'island' },
			});

			await expect(processor.processGrouped([entry('a.tsx'), entry('b.tsx')])).rejects.toThrow(
				'The grouped entries /test/project/src/islands/a.tsx and /test/project/src/islands/b.tsx are both named "island", so one would overwrite the output of the other.',
			);
			expect(bundleGroupedEntriesSpy).not.toHaveBeenCalled();
		});

		test('rejects conflicting defines in one grouped build', async () => {
			const processor = createProcessor();

			await expect(
				processor.processGrouped([
					{
						kind: 'script',
						source: 'file',
						filepath: '/test/project/src/islands/a.tsx',
						sourceKey: keyOf('/test/project/src/islands/a.tsx'),
						groupedBundle: { id: 'ecopages-app-browser-client', entryName: 'island-a' },
						bundleOptions: { define: { __SHARED__: 'true' } },
					},
					{
						kind: 'script',
						source: 'file',
						filepath: '/test/project/src/islands/b.tsx',
						sourceKey: keyOf('/test/project/src/islands/b.tsx'),
						groupedBundle: { id: 'ecopages-app-browser-client', entryName: 'island-b' },
						bundleOptions: { define: { __SHARED__: 'false' } },
					},
				]),
			).rejects.toThrow('Grouped script entries have conflicting bundleOptions.define values for "__SHARED__"');
		});

		test('bundles grouped file entries together and maps outputs by entry name', async () => {
			const processor = createProcessor();
			const bundleScriptsSpy = vi
				.spyOn(processor as never as { bundleScripts: (typeof processor)['bundleScripts'] }, 'bundleScripts')
				.mockResolvedValue(
					new Map([
						['island-a', { filepath: '/test/project/.eco/public/assets/island-a-hash.js', inputPaths: [] }],
						['island-b', { filepath: '/test/project/.eco/public/assets/island-b-hash.js', inputPaths: [] }],
					]),
				);

			const results = await processor.processGrouped([
				{
					kind: 'script',
					source: 'file',
					filepath: '/test/project/src/islands/a.tsx',
					sourceKey: keyOf('/test/project/src/islands/a.tsx'),
					groupedBundle: { id: 'ecopages-app-browser-client', entryName: 'island-a' },
				},
				{
					kind: 'script',
					source: 'file',
					filepath: '/test/project/src/islands/b.tsx',
					sourceKey: keyOf('/test/project/src/islands/b.tsx'),
					groupedBundle: { id: 'ecopages-app-browser-client', entryName: 'island-b' },
				},
			]);

			expect(bundleScriptsSpy).toHaveBeenCalledTimes(1);
			expect(results.map((asset) => asset.filepath)).toEqual([
				'/test/project/.eco/public/assets/island-a-hash.js',
				'/test/project/.eco/public/assets/island-b-hash.js',
			]);
			expect(results[0]?.groupedBundle).toEqual({ id: 'ecopages-app-browser-client', entryName: 'island-a' });
		});

		test('rejects a grouped build without an entry output record', async () => {
			const processor = createProcessor();
			vi.spyOn(
				processor as never as { bundleScripts: (typeof processor)['bundleScripts'] },
				'bundleScripts',
			).mockResolvedValue(new Map());

			await expect(
				processor.processGrouped([
					{
						kind: 'script',
						source: 'file',
						filepath: '/test/project/src/islands/a.tsx',
						sourceKey: keyOf('/test/project/src/islands/a.tsx'),
						groupedBundle: { id: 'ecopages-app-browser-client', entryName: 'island-a' },
					},
				]),
			).rejects.toThrow('Missing grouped bundle output for island-a');
		});
	});
});

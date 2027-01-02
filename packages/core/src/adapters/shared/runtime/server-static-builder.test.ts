import assert from 'node:assert/strict';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
	prepareExportDirectory,
	ServerStaticBuilder,
	type ServeOptions,
	type ServerStaticBuilderLogger,
} from './server-static-builder';
import { fileSystem } from '@ecopages/file-system';
import { resolveEntryFile, DEFAULT_ENTRY_FILE, ENTRY_FILE_ENV } from '../../../utils/resolve-entry-file';
import type { BuildAdapter, BuildResult } from '../../../build/build-adapter';
import { createAppBuildManifest } from '../../../build/contracts/build-manifest.ts';
import { BuildQueue } from '../../../build/runtime/build-queue.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { createHtmlPageModuleScriptState } from '../../../html-pages/html-page-module-script-state.ts';
import type { AppRuntime } from '../../../config/assembly/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types';
import type { StaticSiteGenerator } from '../../../static-site-generator/static-site-generator';
import type { RouteRegistry } from '../../../router/server/route-registry';
import type { CacheStrategy } from '../../../types/cache-types.ts';
import type { StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer';
import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import os from 'node:os';
import { createBuildSuccess } from '../../../__fixtures__/build/build-result.ts';
import { defineGet } from '../http/define-api-handler.ts';
import { emitProductionServerModules, type ServerGraphEntry } from '../../../build/cache/pages-unified-graph-build.ts';
import { getServerBundleOutputPaths } from '../../../build/server-bundle-deploy-manifest.ts';
import { createSourceKeysRuntime } from '../../../__fixtures__/runtime/source-keys-runtime.ts';

const writeGeneratedFiles = async (): Promise<void> => {};

vi.mock('../../../build/cache/pages-unified-graph-build.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../../build/cache/pages-unified-graph-build.ts')>()),
	emitProductionServerModules: vi.fn(),
}));

let tmpDir: string;

const importServerModule = async (): Promise<Record<string, unknown>> => ({});

function createMockDependencies() {
	const calls = {
		staticSiteGeneratorRun: [] as Array<unknown>,
		integrationSetup: 0,
		processorSetup: 0,
		warn: [] as Array<[string, string | undefined]>,
		info: [] as string[],
		error: [] as string[],
	};

	const StaticSiteGenerator = {
		writeDefaults() {},
		run: async (options: unknown) => {
			calls.staticSiteGeneratorRun.push(options);
		},
	} as unknown as StaticSiteGenerator;

	const mockIntegration = {
		extensions: ['.tsx'],
		plugins: [],
		appTypes: () => ({}),
		listServerRequirements: () => [],
		setup: async () => {
			calls.integrationSetup += 1;
		},
	} as any;

	const mockProcessor = {
		plugins: [],
		appTypes: () => ({}),
		getAssetCapabilities: () => [],
		canProcessAsset: () => false,
		setContext: () => {},
		setup: async () => {
			calls.processorSetup += 1;
			fs.mkdirSync(path.join(tmpDir, 'dist', 'client', 'images'), { recursive: true });
			fs.writeFileSync(path.join(tmpDir, 'dist', 'client', 'images', 'processor.webp'), 'processor-output');
		},
	} as any;

	const AppConfig = {
		rootDir: tmpDir,
		srcDir: 'src',
		publicDir: 'public',
		distDir: 'dist',
		build: { standalone: false, output: 'auto', inlineStylesheets: 'auto' },
		integrations: [mockIntegration],
		processors: new Map([['image-processor', mockProcessor]]),
		loaders: new Map(),
		absolutePaths: {
			distDir: path.join(tmpDir, 'dist', 'client'),
			workDir: path.join(tmpDir, '.eco'),
		} as EcoPagesAppConfig['absolutePaths'],
	} as unknown as EcoPagesAppConfig;

	const buildAdapter: BuildAdapter = {
		async build(): Promise<BuildResult> {
			return createBuildSuccess();
		},
		resolve(importPath: string): string {
			return importPath;
		},
	};
	AppConfig.appRuntime = {
		buildAdapter,
		buildManifest: createAppBuildManifest([]),
		buildQueue: new BuildQueue(buildAdapter),
		origin: 'http://localhost:3000',
		hmr: null,
		runtimeAssetsPrepared: false,
		integrationActivations: new Map(),
		...createSourceKeysRuntime('/test'),
		htmlPageModuleScripts: createHtmlPageModuleScriptState(),
		serverGraphPackagesOutsideRoot: new Map(),
	} as unknown as AppRuntime;

	const ServeOptions: ServeOptions = {
		hostname: 'localhost',
		port: 3000,
	};

	const Router = { templateRoutes: [] } as unknown as RouteRegistry;
	const RouteRendererFactory = {} as StaticGenerationRendererResolver;
	const logger: ServerStaticBuilderLogger = {
		warn: (message: string, detail?: string) => {
			calls.warn.push([message, detail]);
		},
		info: (message: string) => {
			calls.info.push(message);
		},
		debug: () => {},
		error: (message: string) => {
			calls.error.push(message);
		},
	};

	return {
		calls,
		StaticSiteGenerator,
		AppConfig,
		mockIntegration,
		mockProcessor,
		logger,
		ServeOptions,
		Router,
		RouteRendererFactory,
	};
}

describe('resolveEntryFile', () => {
	const emptyEnv: Record<string, string | undefined> = {};

	it('returns the explicit entryFile when provided', () => {
		expect(resolveEntryFile({ entryFile: 'src/server.ts', env: emptyEnv, argv: ['node', '--port', '3000'] })).toBe(
			'src/server.ts',
		);
	});

	it('falls back to ECOPAGES_ENTRY_FILE when no explicit arg', () => {
		expect(
			resolveEntryFile({
				env: { [ENTRY_FILE_ENV]: 'from-env.ts' },
				argv: ['node', '--port', '3000'],
			}),
		).toBe('from-env.ts');
	});

	it('prefers explicit entryFile over env var', () => {
		expect(
			resolveEntryFile({
				entryFile: 'arg-wins.ts',
				env: { [ENTRY_FILE_ENV]: 'env-loses.ts' },
				argv: ['node', '--entry-file', 'flag.ts'],
			}),
		).toBe('arg-wins.ts');
	});

	it('prefers env var over --entry-file flag', () => {
		expect(
			resolveEntryFile({
				env: { [ENTRY_FILE_ENV]: 'env-wins.ts' },
				argv: ['node', '--entry-file', 'flag-loses.ts'],
			}),
		).toBe('env-wins.ts');
	});

	it('reads --entry-file from argv when no arg or env', () => {
		expect(
			resolveEntryFile({
				env: emptyEnv,
				argv: ['node', '--entry-file', 'flag-wins.ts', '--port', '3000'],
			}),
		).toBe('flag-wins.ts');
	});

	it('supports the -e short alias for --entry-file', () => {
		expect(
			resolveEntryFile({
				env: emptyEnv,
				argv: ['node', '-e', 'short-alias.ts'],
			}),
		).toBe('short-alias.ts');
	});

	it('tolerates unknown flags without throwing', () => {
		expect(
			resolveEntryFile({
				env: emptyEnv,
				argv: ['node', '--unknown-flag', 'value', '--entry-file', 'safe.ts'],
			}),
		).toBe('safe.ts');
	});

	it(`returns ${DEFAULT_ENTRY_FILE} default when no source provides a value`, () => {
		expect(
			resolveEntryFile({
				env: emptyEnv,
				argv: ['node', '--port', '3000', '--hostname', 'localhost'],
			}),
		).toBe(DEFAULT_ENTRY_FILE);
	});

	it('ignores positional args (defined-args-only contract)', () => {
		expect(
			resolveEntryFile({
				env: emptyEnv,
				argv: ['node', 'src/server.ts', '--port', '3000'],
			}),
		).toBe(DEFAULT_ENTRY_FILE);
	});

	it('treats empty strings as missing (falls through to next source)', () => {
		expect(
			resolveEntryFile({
				entryFile: '',
				env: { [ENTRY_FILE_ENV]: 'env-fallback.ts' },
				argv: ['node', '--entry-file', 'flag-fallback.ts'],
			}),
		).toBe('env-fallback.ts');
	});
});

describe('ServerStaticBuilder', () => {
	beforeEach(() => {
		tmpDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'server-static-builder-test-')));
	});

	afterEach(() => {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	function createAppConfigWithOutputDirectory(appConfig: EcoPagesAppConfig, outputDir: string): EcoPagesAppConfig {
		return {
			...appConfig,
			distDir: path.relative(tmpDir, outputDir),
			absolutePaths: {
				...appConfig.absolutePaths,
				distDir: path.join(outputDir, 'client'),
			},
		};
	}

	describe('build', () => {
		it('re-runs refreshRuntimeAssets even if adapter init already prepared runtime assets', async () => {
			const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger, calls } =
				createMockDependencies();
			const runtime = {
				...requireAppRuntime(AppConfig),
				runtimeAssetsPrepared: true,
			};
			const appConfig = {
				...AppConfig,
				appRuntime: runtime,
			} as EcoPagesAppConfig;

			const builder = new ServerStaticBuilder({
				appConfig,
				runtime,
				staticSiteGenerator: StaticSiteGenerator,
				serveOptions: ServeOptions,
				logger,
			});

			await builder.build(undefined, {
				router: Router,
				routeRendererFactory: RouteRendererFactory,
				importServerModule,
				writeGeneratedFiles,
			});

			expect(calls.processorSetup).toBe(1);
			expect(calls.integrationSetup).toBe(0);
			expect(requireAppRuntime(appConfig).runtimeAssetsPrepared).toBe(true);
		});

		it('sets up once when the export was prepared before the build', async () => {
			const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger, calls } =
				createMockDependencies();
			const builder = new ServerStaticBuilder({
				appConfig: AppConfig,
				runtime: AppConfig.appRuntime!,
				staticSiteGenerator: StaticSiteGenerator,
				serveOptions: ServeOptions,
				logger,
			});

			await builder.prepareExport();
			expect(calls.processorSetup).toBe(1);

			await builder.build(undefined, {
				router: Router,
				routeRendererFactory: RouteRendererFactory,
				importServerModule,
				writeGeneratedFiles,
			});
			expect(calls.processorSetup).toBe(1);

			await builder.build(undefined, {
				router: Router,
				routeRendererFactory: RouteRendererFactory,
				importServerModule,
				writeGeneratedFiles,
			});
			expect(calls.processorSetup).toBe(2);
		});

		it('should run static site generator with correct options', async () => {
			const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger, calls } =
				createMockDependencies();

			const builder = new ServerStaticBuilder({
				appConfig: AppConfig,
				runtime: AppConfig.appRuntime!,
				staticSiteGenerator: StaticSiteGenerator,
				serveOptions: ServeOptions,
				logger,
			});

			await builder.build(undefined, {
				router: Router,
				routeRendererFactory: RouteRendererFactory,
				importServerModule,
				writeGeneratedFiles,
			});

			assert.deepEqual(calls.staticSiteGeneratorRun, [
				{
					router: Router,
					baseUrl: 'http://localhost:3000',
					routeRendererFactory: RouteRendererFactory,
					staticRoutes: undefined,
					errorPageLoaders: undefined,
					force: false,
					keepGoing: undefined,
				},
			]);
		});

		it('should handle custom serve options for base URL', async () => {
			const { AppConfig, StaticSiteGenerator, Router, RouteRendererFactory, logger, calls } =
				createMockDependencies();

			const customServeOptions: ServeOptions = {
				hostname: '0.0.0.0',
				port: 8080,
			};

			const builder = new ServerStaticBuilder({
				appConfig: AppConfig,
				runtime: AppConfig.appRuntime!,
				staticSiteGenerator: StaticSiteGenerator,
				serveOptions: customServeOptions,
				logger,
			});

			await builder.build(undefined, {
				router: Router,
				routeRendererFactory: RouteRendererFactory,
				importServerModule,
				writeGeneratedFiles,
			});

			assert.equal((calls.staticSiteGeneratorRun[0] as { baseUrl: string }).baseUrl, 'http://0.0.0.0:8080');
		});

		it('should allow build-time base URL overrides', async () => {
			const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger, calls } =
				createMockDependencies();

			const builder = new ServerStaticBuilder({
				appConfig: AppConfig,
				runtime: AppConfig.appRuntime!,
				staticSiteGenerator: StaticSiteGenerator,
				serveOptions: ServeOptions,
				logger,
			});

			await builder.build(
				{ baseUrl: 'http://localhost:41731' },
				{
					router: Router,
					routeRendererFactory: RouteRendererFactory,
					importServerModule,
					writeGeneratedFiles,
				},
			);

			assert.equal((calls.staticSiteGeneratorRun[0] as { baseUrl: string }).baseUrl, 'http://localhost:41731');
		});

		it('should rebuild integration runtime assets after resetting the export directory', async () => {
			const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger, calls } =
				createMockDependencies();

			const builder = new ServerStaticBuilder({
				appConfig: AppConfig,
				runtime: AppConfig.appRuntime!,
				staticSiteGenerator: StaticSiteGenerator,
				serveOptions: ServeOptions,
				logger,
			});

			await builder.build(undefined, {
				router: Router,
				routeRendererFactory: RouteRendererFactory,
				importServerModule,
				writeGeneratedFiles,
			});

			assert.equal(calls.integrationSetup, 0);
		});

		it('should rebuild processor-owned assets after resetting the export directory', async () => {
			const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger, calls } =
				createMockDependencies();

			const builder = new ServerStaticBuilder({
				appConfig: AppConfig,
				runtime: AppConfig.appRuntime!,
				staticSiteGenerator: StaticSiteGenerator,
				serveOptions: ServeOptions,
				logger,
			});

			await builder.build(undefined, {
				router: Router,
				routeRendererFactory: RouteRendererFactory,
				importServerModule,
				writeGeneratedFiles,
			});

			assert.equal(calls.processorSetup, 1);
			assert.equal(
				fs.readFileSync(path.join(tmpDir, 'dist', 'client', 'images', 'processor.webp'), 'utf8'),
				'processor-output',
			);
		});

		it('should reset stale export contents before regenerating the public output', async () => {
			const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger } =
				createMockDependencies();

			const publicDir = path.join(tmpDir, 'src', 'public');
			const distDir = AppConfig.absolutePaths.distDir;
			fs.mkdirSync(publicDir, { recursive: true });
			fs.mkdirSync(path.join(distDir, '.server-modules-meta'), { recursive: true });
			fs.writeFileSync(path.join(publicDir, 'site.css'), 'body { color: red; }');
			fs.writeFileSync(path.join(distDir, '.server-modules-meta', 'stale.js'), 'stale');

			const builder = new ServerStaticBuilder({
				appConfig: AppConfig,
				runtime: AppConfig.appRuntime!,
				staticSiteGenerator: StaticSiteGenerator,
				serveOptions: ServeOptions,
				logger,
			});

			await builder.build(undefined, {
				router: Router,
				routeRendererFactory: RouteRendererFactory,
				importServerModule,
				writeGeneratedFiles,
			});

			expect(fs.existsSync(path.join(distDir, '.server-modules-meta'))).toBe(false);
			expect(fs.readFileSync(path.join(distDir, 'site.css'), 'utf8')).toBe('body { color: red; }');
		});

		describe('server graph', () => {
			function setupBundleFixture(name: string) {
				const distDir = path.join(tmpDir, 'bundle-entry', name);
				fs.mkdirSync(distDir, { recursive: true });
				return distDir;
			}

			it('builds no server graph when nothing needs a server', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger, calls } =
					createMockDependencies();
				const distDir = setupBundleFixture('no-endpoints');
				fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);

				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
				});

				await builder.build(undefined, {
					router: Router,
					routeRendererFactory: RouteRendererFactory,
					importServerModule,
					writeGeneratedFiles,
				});

				expect(calls.info).not.toContain('Server graph ready');
				expect(fs.existsSync(path.join(distDir, 'server', 'manifest.json'))).toBe(false);
			});

			it('builds the server graph when the registry holds an endpoint route and nothing else needs a server', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, RouteRendererFactory, logger } =
					createMockDependencies();
				const distDir = setupBundleFixture('endpoint-route');
				fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);
				const buildCalls = recordServerEntryBuilds();
				const router = {
					templateRoutes: [
						{ pathname: '/health', kind: 'exact', role: 'endpoint', filePath: 'health.api.ts' },
					],
				} as unknown as RouteRegistry;

				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
				});

				const importHealthModule = vi.fn(async () => ({
					GET: defineGet({ handler: async ({ response }) => response.json({ status: 'ok' }) }),
				}));

				await builder.build(undefined, {
					router,
					routeRendererFactory: RouteRendererFactory,
					importServerModule: importHealthModule,
					writeGeneratedFiles,
				});

				expect(importHealthModule).toHaveBeenCalledWith('health.api.ts');
				assert.equal(buildCalls.length, 1);
				assert.ok(fs.existsSync(path.join(distDir, 'server', 'manifest.json')));
			});

			describe('a Page that needs a server at run time', () => {
				async function buildWithPage(
					name: string,
					page: unknown,
					defaultStrategy: CacheStrategy = 'static',
				): Promise<number> {
					const { AppConfig, StaticSiteGenerator, ServeOptions, logger } = createMockDependencies();
					const distDir = setupBundleFixture(name);
					fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
					const appConfig = {
						...createAppConfigWithOutputDirectory(AppConfig, distDir),
						cache: { defaultStrategy },
					};
					const buildCalls = recordServerEntryBuilds();
					const router = {
						templateRoutes: [
							{ pathname: '/page', kind: 'exact', role: 'page', filePath: 'src/pages/page.tsx' },
						],
					} as unknown as RouteRegistry;
					const routeRendererFactory = {
						getPageRenderer: () => ({ loadPageModule: async () => ({ default: page }) }),
						getExplicitViewRenderer: () => null,
					} as unknown as StaticGenerationRendererResolver;

					await new ServerStaticBuilder({
						appConfig,
						runtime: AppConfig.appRuntime!,
						staticSiteGenerator: StaticSiteGenerator,
						serveOptions: ServeOptions,
						logger,
					}).build(undefined, { router, routeRendererFactory, importServerModule, writeGeneratedFiles });

					return buildCalls.length;
				}

				const withCache = (cache: unknown) => Object.assign(() => '', { cache });

				it.each([
					['dynamic', withCache('dynamic')],
					['revalidating', withCache({ revalidate: 60, tags: ['a'] })],
					['cache function', withCache(() => ({ revalidate: 60 }))],
					['middleware', Object.assign(() => '', { cache: 'dynamic', middleware: [() => undefined] })],
				])('builds the server graph for a %s Page when nothing else needs a server', async (label, page) => {
					expect(await buildWithPage(`page-${label.replaceAll(' ', '-')}`, page)).toBe(1);
				});

				it.each([
					['static', withCache('static')],
					['without a cache', withCache(undefined)],
					['an HTML Page', 'plain html'],
				])('builds static-only for a %s Page', async (label, page) => {
					expect(await buildWithPage(`static-${label.replaceAll(' ', '-')}`, page)).toBe(0);
				});

				it.each([
					['dynamic', 'dynamic' as const],
					['revalidating', { revalidate: 60 }],
				])(
					'builds the server graph for a Page and an HTML Page that use a %s default strategy',
					async (label, defaultStrategy) => {
						expect(
							await buildWithPage(`default-${label}-page`, withCache(undefined), defaultStrategy),
						).toBe(1);
						expect(await buildWithPage(`default-${label}-html`, 'plain html', defaultStrategy)).toBe(1);
					},
				);

				it('builds static-only when every Page is static and the default strategy is static', async () => {
					expect(await buildWithPage('default-static', withCache(undefined), 'static')).toBe(0);
				});

				it('keeps a Page that declares a static cache static under a dynamic default strategy', async () => {
					expect(await buildWithPage('default-dynamic-own-static', withCache('static'), 'dynamic')).toBe(0);
				});
			});

			it('asks each Integration what needs a server once the static export has built the browser scripts', async () => {
				const { calls, AppConfig, mockIntegration, StaticSiteGenerator, ServeOptions, Router, logger } =
					createMockDependencies();
				const distDir = setupBundleFixture('requirements-after-export');
				fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
				mockIntegration.listServerRequirements = () =>
					calls.staticSiteGeneratorRun.length > 0
						? [{ source: 'src/save.ts', reason: 'declares a function a script calls' }]
						: [];
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);
				const buildCalls = recordServerEntryBuilds();

				await new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
				}).build(undefined, {
					router: Router,
					routeRendererFactory: {} as StaticGenerationRendererResolver,
					importServerModule,
					writeGeneratedFiles,
				});

				assert.equal(buildCalls.length, 1);
			});

			it.each([['src/pages/health.api.ts'], ['src/pages/health.api.js']])(
				'fails the build on the endpoint file %p without a method export before publishing the bundle',
				async (filePath) => {
					const { AppConfig, StaticSiteGenerator, ServeOptions, RouteRendererFactory, logger, calls } =
						createMockDependencies();
					const distDir = setupBundleFixture('broken-endpoint-route');
					fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
					const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);
					const buildCalls = recordServerEntryBuilds();
					const router = {
						templateRoutes: [{ pathname: '/health', kind: 'exact', role: 'endpoint', filePath }],
					} as unknown as RouteRegistry;

					const builder = new ServerStaticBuilder({
						appConfig,
						runtime: AppConfig.appRuntime!,
						staticSiteGenerator: StaticSiteGenerator,
						serveOptions: ServeOptions,
						logger,
					});

					await expect(
						builder.build(undefined, {
							router,
							routeRendererFactory: RouteRendererFactory,
							importServerModule: async () => ({ helper: () => 'not a handler' }),
							writeGeneratedFiles,
						}),
					).rejects.toThrow(`${filePath} defines the endpoint "/health" but exports no request handler.`);
					assert.equal(buildCalls.length, 0);
					assert.equal(calls.staticSiteGeneratorRun.length, 0);
				},
			);

			it('fails the build on a broken endpoint file before publishing the bundle even with keepGoing', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, RouteRendererFactory, logger, calls } =
					createMockDependencies();
				const distDir = setupBundleFixture('broken-endpoint-keep-going');
				fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);
				const buildCalls = recordServerEntryBuilds();
				const filePath = 'src/pages/health.api.ts';
				const router = {
					templateRoutes: [{ pathname: '/health', kind: 'exact', role: 'endpoint', filePath }],
				} as unknown as RouteRegistry;
				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
				});

				await expect(
					builder.build(
						{ keepGoing: true },
						{
							router,
							routeRendererFactory: RouteRendererFactory,
							importServerModule: async () => ({ helper: () => 'not a handler' }),
							writeGeneratedFiles,
						},
					),
				).rejects.toThrow(`${filePath} defines the endpoint "/health" but exports no request handler.`);
				assert.equal(buildCalls.length, 0);
				assert.equal(calls.staticSiteGeneratorRun.length, 0);
			});

			it('fails the build on a Page that cannot be loaded even with keepGoing', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, logger, calls } = createMockDependencies();
				const distDir = setupBundleFixture('broken-page-keep-going');
				fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);
				const router = {
					templateRoutes: [{ pathname: '/about', kind: 'exact', role: 'page', filePath: 'about.tsx' }],
				} as unknown as RouteRegistry;
				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
				});

				await expect(
					builder.build(
						{ keepGoing: true },
						{
							router,
							routeRendererFactory: {
								getPageRenderer: () => ({
									loadPageModule: async () => {
										throw new Error('about.tsx: SyntaxError');
									},
								}),
							} as unknown as StaticGenerationRendererResolver,
							importServerModule,
							writeGeneratedFiles,
						},
					),
				).rejects.toThrow('about.tsx: SyntaxError');
				assert.equal(calls.staticSiteGeneratorRun.length, 0);
			});

			it('builds no server graph when the registry holds only Static Pages', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, logger } = createMockDependencies();
				const distDir = setupBundleFixture('page-route');
				fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);
				const buildCalls = recordServerEntryBuilds();
				const router = {
					templateRoutes: [{ pathname: '/about', kind: 'exact', role: 'page', filePath: 'about.tsx' }],
				} as unknown as RouteRegistry;

				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
				});

				await builder.build(undefined, {
					router,
					routeRendererFactory: {
						getPageRenderer: () => ({ loadPageModule: async () => ({ default: () => '' }) }),
					} as unknown as StaticGenerationRendererResolver,
					importServerModule,
					writeGeneratedFiles,
				});

				assert.equal(buildCalls.length, 0);
			});

			it('throws when entry file does not exist', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger } =
					createMockDependencies();
				const distDir = setupBundleFixture('missing-entry');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);

				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
					entryFile: 'nonexistent.ts',
					serverRoutes: ['GET /api/health'],
				});

				await assert.rejects(
					builder.build(undefined, {
						router: Router,
						routeRendererFactory: RouteRendererFactory,
						importServerModule,
						writeGeneratedFiles,
					}),
					/Cannot build the server: entry file "nonexistent.ts" not found/,
				);
			});

			/**
			 * Records each server graph build and writes the entry file it would emit, without running Rolldown.
			 */
			function recordServerEntryBuilds(): ServerGraphEntry[] {
				const serverEntries: ServerGraphEntry[] = [];
				vi.mocked(emitProductionServerModules).mockImplementation(async (options) => {
					const { serverOutdir } = getServerBundleOutputPaths(options.appConfig);
					fs.mkdirSync(serverOutdir, { recursive: true });
					if (options.serverEntry) {
						serverEntries.push(options.serverEntry);
						fs.writeFileSync(path.join(serverOutdir, 'app.mjs'), 'export {};\n');
					}
					return { outdir: serverOutdir, modules: {} };
				});
				return serverEntries;
			}

			it('falls back to ECOPAGES_ENTRY_FILE env var when entryFile arg is not provided', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger } =
					createMockDependencies();
				const distDir = setupBundleFixture('env-entry');
				fs.writeFileSync(path.join(tmpDir, 'server.ts'), 'await Promise.resolve();', 'utf8');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);
				const buildCalls = recordServerEntryBuilds();
				vi.stubEnv(ENTRY_FILE_ENV, 'server.ts');

				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
					serverRoutes: ['GET /api/health'],
				});

				await builder.build(undefined, {
					router: Router,
					routeRendererFactory: RouteRendererFactory,
					importServerModule,
					writeGeneratedFiles,
				});

				assert.deepEqual(
					buildCalls.map((call) => call.entryPath),
					[path.join(tmpDir, 'server.ts')],
				);
			});

			it('prefers constructor entryFile over ECOPAGES_ENTRY_FILE env var', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger } =
					createMockDependencies();
				const distDir = setupBundleFixture('precedence-entry');
				fs.writeFileSync(path.join(tmpDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
				fs.writeFileSync(path.join(tmpDir, 'env-wins.ts'), 'await Promise.resolve();', 'utf8');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);
				const buildCalls = recordServerEntryBuilds();
				vi.stubEnv(ENTRY_FILE_ENV, 'env-wins.ts');

				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
					entryFile: 'app.ts',
					serverRoutes: ['GET /api/health'],
				});

				await builder.build(undefined, {
					router: Router,
					routeRendererFactory: RouteRendererFactory,
					importServerModule,
					writeGeneratedFiles,
				});

				assert.deepEqual(
					buildCalls.map((call) => call.entryPath),
					[path.join(tmpDir, 'app.ts')],
				);
			});

			it('builds the server graph with the config module as an entry', async () => {
				const { AppConfig, StaticSiteGenerator, ServeOptions, Router, RouteRendererFactory, logger } =
					createMockDependencies();
				const distDir = setupBundleFixture('external-packages');
				const rootDir = tmpDir;
				fs.writeFileSync(path.join(rootDir, 'app.ts'), 'await Promise.resolve();', 'utf8');
				const appConfig = createAppConfigWithOutputDirectory(AppConfig, distDir);

				const buildCalls = recordServerEntryBuilds();

				const builder = new ServerStaticBuilder({
					appConfig,
					runtime: AppConfig.appRuntime!,
					staticSiteGenerator: StaticSiteGenerator,
					serveOptions: ServeOptions,
					logger,
					serverRoutes: ['GET /api/health'],
				});

				await builder.build(undefined, {
					router: Router,
					routeRendererFactory: RouteRendererFactory,
					importServerModule,
					writeGeneratedFiles,
				});

				assert.equal(buildCalls.length, 1);
				assert.equal(buildCalls[0]?.sourceConfig, appConfig.absolutePaths.config);
				assert.equal(buildCalls[0]?.serveConfig, true);
				assert.ok(fs.existsSync(path.join(distDir, 'server', 'manifest.json')));
			});
		});
	});
});

describe('prepareExportDirectory', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('names the file a running server locks, and the fix, when it cannot empty the output folder', () => {
		const rootDir = path.resolve('/app');
		const locked = path.join(rootDir, 'dist/server/node_modules/@img/sharp-win32-x64/lib/sharp.node');
		const busy = Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${locked}'`), {
			code: 'EBUSY',
			path: locked,
		});
		vi.spyOn(fileSystem, 'ensureDir').mockImplementation(() => {
			throw busy;
		});

		expect(() =>
			prepareExportDirectory({
				rootDir,
				distDir: 'dist',
				absolutePaths: { distDir: path.join(rootDir, 'dist/client') },
			} as EcoPagesAppConfig),
		).toThrow(
			`Cannot empty ${path.join(rootDir, 'dist')}: ${locked} is in use or read-only. On Windows, a running ecopages start of this build holds its native addons open: stop the server, then build again.`,
		);
	});
});

import { beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { RolldownBuildAdapter } from '../../build/rolldown/rolldown-build-adapter.ts';
import { requireAppRuntime } from './app-runtime.ts';
import { DEFAULT_ECOPAGES_HOSTNAME, DEFAULT_ECOPAGES_PORT } from '../../constants.ts';
import { appLogger } from '../../global/app-logger.ts';
import type { IntegrationPlugin } from '../../plugins/integration-plugin.ts';
import {
	TestIntegrationPlugin,
	testIntegrationConfig,
	TestStringRenderer,
} from '../../__fixtures__/test-integration.ts';
import { Processor } from '../../plugins/processor.ts';
import { fileSystem } from '@ecopages/file-system';
import { finalizeEcoPagesConfig } from './finalize-config.ts';
import { finalizeServeConfig } from './finalize-serve-config.ts';
import type { ServeConfig } from '../../deployment/serve-config.ts';
import type { EcoPagesUserConfig } from '../user-config-types.ts';
import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';
import { requireBuildRuntime } from '../../utils/app-runtime.ts';
import { describeStylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import { BASE_PATH_ENV, BASE_URL_ENV, getBasePath, getBaseUrl } from '../../utils/base-path.ts';

const createMockIntegration = (
	name: string,
	extensions: string[],
	plugins: EcoBuildPlugin[] = [],
): IntegrationPlugin => {
	return new (class extends TestIntegrationPlugin {
		override plugins(): EcoBuildPlugin[] {
			return plugins;
		}
	})(testIntegrationConfig({ name, extensions, renderer: TestStringRenderer }));
};

/** The serve config `eco.serve.mjs` records for `integration`, for a graph two folders below the app root. */
const serveConfigOf = ({ serve, serveIntegration }: IntegrationPlugin): ServeConfig => ({
	data: {
		rootFromGraph: '../..',
		integrations: [serve],
		stylesheets: describeStylesheetKinds(),
		sitemapPath: null,
		publicErrorPages: [],
	},
	integrations: [serveIntegration],
});

const finalize = (userConfig: EcoPagesUserConfig = {}) =>
	finalizeEcoPagesConfig({
		rootDir: '/project',
		integrations: [createMockIntegration('test', ['.test.ts'])],
		...userConfig,
	});

describe('finalizeEcoPagesConfig configModuleFiles', () => {
	test('lists the files a config loaded from source imports', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-config-module-files-')));
		try {
			const optionsPath = path.join(rootDir, 'src/options.ts');
			const configFilePath = path.join(rootDir, 'eco.config.ts');
			fs.mkdirSync(path.dirname(optionsPath), { recursive: true });
			fs.mkdirSync(path.dirname(configFilePath), { recursive: true });
			fs.writeFileSync(optionsPath, 'export const options = { a: 1 };\n');
			fs.writeFileSync(
				configFilePath,
				`import { options } from './${path.relative(path.dirname(configFilePath), optionsPath)}';\nexport default { options };\n`,
			);

			const appConfig = await finalizeEcoPagesConfig({ rootDir }, { configFilePath });

			expect(appConfig.absolutePaths.configModuleFiles.sort()).toEqual([configFilePath, optionsPath].sort());
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	test('lists only the default config path for an in-memory config', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-config-module-files-')));
		try {
			fs.writeFileSync(path.join(rootDir, 'eco.config.ts'), "import './never-scanned';\nexport default {};\n");

			const appConfig = await finalizeEcoPagesConfig({ rootDir });

			expect(appConfig.absolutePaths.configModuleFiles).toEqual([path.join(rootDir, 'eco.config.ts')]);
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});
});

describe('finalizeEcoPagesConfig headers', () => {
	test('keeps a valid headers option on the config', async () => {
		const headers = [{ source: '/**', headers: { 'Cross-Origin-Opener-Policy': 'same-origin' } }];

		expect((await finalize({ headers })).headers).toEqual(headers);
	});

	test('rejects a source that is not a path pattern', async () => {
		await expect(finalize({ headers: [{ source: 'assets', headers: {} }] })).rejects.toThrow(
			'Invalid "headers" option at index 0',
		);
	});
});

describe('finalizeEcoPagesConfig maxRequestBodySize', () => {
	test('keeps a size in bytes or Infinity and defaults to 10 MiB', async () => {
		expect((await finalize({ maxRequestBodySize: 1024 })).maxRequestBodySize).toBe(1024);
		expect((await finalize({ maxRequestBodySize: Number.POSITIVE_INFINITY })).maxRequestBodySize).toBe(
			Number.POSITIVE_INFINITY,
		);
		expect((await finalize({})).maxRequestBodySize).toBe(10 * 1024 * 1024);
	});

	test.each([0, -1, Number.NaN, '1024', true])('rejects %s', async (size) => {
		await expect(finalize({ maxRequestBodySize: size as number })).rejects.toThrow(
			'Invalid "maxRequestBodySize" option',
		);
	});
});

describe('finalizeEcoPagesConfig maxWebSocketMessageSize', () => {
	test('keeps a size in bytes or Infinity and defaults to 1 MiB', async () => {
		expect((await finalize({ maxWebSocketMessageSize: 1024 })).maxWebSocketMessageSize).toBe(1024);
		expect((await finalize({ maxWebSocketMessageSize: Number.POSITIVE_INFINITY })).maxWebSocketMessageSize).toBe(
			Number.POSITIVE_INFINITY,
		);
		expect((await finalize({})).maxWebSocketMessageSize).toBe(1024 * 1024);
	});

	test.each([0, -1, Number.NaN, '1024', true])('rejects %s', async (size) => {
		await expect(finalize({ maxWebSocketMessageSize: size as number })).rejects.toThrow(
			'Invalid "maxWebSocketMessageSize" option',
		);
	});
});

describe('finalizeEcoPagesConfig trustProxy', () => {
	test('keeps the option and leaves it unset by default', async () => {
		expect((await finalize({ trustProxy: true })).trustProxy).toBe(true);
		expect((await finalize({ trustProxy: { proto: true } })).trustProxy).toEqual({ proto: true });
		expect((await finalize({})).trustProxy).toBeUndefined();
	});
});

describe('finalizeEcoPagesConfig allowedHosts', () => {
	test('keeps the option and leaves it unset by default', async () => {
		expect((await finalize({ allowedHosts: ['shop.example', '*.shop.example'] })).allowedHosts).toEqual([
			'shop.example',
			'*.shop.example',
		]);
		expect((await finalize({ allowedHosts: true })).allowedHosts).toBe(true);
		expect((await finalize({})).allowedHosts).toBeUndefined();
	});

	test.each([['https://shop.example'], ['shop.example:3000'], ['*'], ['']])('rejects the entry %j', async (entry) => {
		await expect(finalize({ allowedHosts: [entry] })).rejects.toThrow('Invalid "allowedHosts" entry');
	});
});

describe('finalizeEcoPagesConfig', () => {
	test('does not run processor setup while finalizing config', async () => {
		const setup = vi.fn(async () => {
			throw new Error('runtime setup should not run during finalization');
		});
		const processor = new (class extends Processor {
			constructor() {
				super({ name: 'runtime-only-processor' });
			}
			override setup = setup;
		})();

		const config = await finalize({ processors: [processor] });

		expect(config.processors.get(processor.name)).toBe(processor);
		expect(setup).not.toHaveBeenCalled();
	});

	test('rejects plugin instances reused through direct config finalization', async () => {
		const firstRoot = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-plugin-owner-first-')));
		const secondRoot = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-plugin-owner-second-')));
		const processor = new (class extends Processor {
			constructor() {
				super({ name: 'shared-processor' });
			}
			async setup() {}
			getConfiguredRootDir() {
				return this.context?.rootDir;
			}
		})();

		try {
			await finalizeEcoPagesConfig({ rootDir: firstRoot, processors: [processor] });

			await expect(finalizeEcoPagesConfig({ rootDir: secondRoot, processors: [processor] })).rejects.toThrow(
				/reused plugin instances for another app.*defineConfig\(\(\) =>/,
			);
			expect(processor.getConfiguredRootDir()).toBeUndefined();
		} finally {
			fs.rmSync(firstRoot, { recursive: true, force: true });
			fs.rmSync(secondRoot, { recursive: true, force: true });
		}
	});

	test('rejects overlapping build plugin names and identifies both Integrations', async () => {
		const integrations = [
			createMockIntegration('first', ['.first'], [{ name: 'shared', environments: ['browser'], setup() {} }]),
			createMockIntegration('second', ['.second'], [{ name: 'shared', environments: ['browser'], setup() {} }]),
		];
		await expect(finalize({ integrations })).rejects.toThrow(
			'Build plugin "shared" for browser is registered by both Integration "first" and Integration "second".',
		);
	});

	test('allows a plugin name registered once per environment', async () => {
		const serverPlugin: EcoBuildPlugin = { name: 'shared', environments: ['server'], setup() {} };
		const browserPlugin: EcoBuildPlugin = { name: 'shared', environments: ['browser'], setup() {} };
		const config = await finalize({
			integrations: [
				createMockIntegration('first', ['.first'], [serverPlugin]),
				createMockIntegration('second', ['.second'], [browserPlugin]),
			],
		});
		expect(requireBuildRuntime(config).buildManifest.server).toEqual([serverPlugin]);
		expect(requireBuildRuntime(config).buildManifest.browser).toEqual([browserPlugin]);
	});

	beforeEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	test('should set baseUrl and rootDir', async () => {
		const config = await finalize({ baseUrl: 'https://example.com' });

		expect(config.baseUrl).toBe('https://example.com');
		expect(config.rootDir).toBe(path.resolve('/project'));
	});

	test('should set default baseUrl it is not set', async () => {
		vi.stubEnv('ECOPAGES_BASE_URL', undefined);
		const config = await finalize();
		expect(config.baseUrl).toBe(`http://${DEFAULT_ECOPAGES_HOSTNAME}:${DEFAULT_ECOPAGES_PORT}`);
		expect(config.distDir).toBe('dist');
		expect(config.workDir).toBe('.eco');
		expect(config.absolutePaths.distDir).toBe(path.resolve('/project', 'dist', 'client'));
		expect(config.absolutePaths.workDir).toBe(path.resolve('/project', '.eco'));
	});

	test('should fall back to ECOPAGES_BASE_URL when baseUrl is not set', async () => {
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://env.example.com');
		const config = await finalize();
		expect(config.baseUrl).toBe('https://env.example.com');
	});

	test('sets the base path on the process, so the last finalized app overwrites it', async () => {
		vi.stubEnv(BASE_PATH_ENV, '/stale');
		const config = await finalize({ basePath: '/docs/' });
		expect(config.basePath).toBe('/docs');
		expect(getBasePath()).toBe('/docs');

		await finalize();
		expect(getBasePath()).toBe('');
	});

	test('sets the baseUrl on the process: the config, ECOPAGES_BASE_URL, then the default', async () => {
		vi.stubEnv(BASE_URL_ENV, 'https://stale.example');
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://env.example.com');
		await finalize({ baseUrl: 'https://config.example.com' });
		expect(getBaseUrl()).toBe('https://config.example.com');

		await finalize();
		expect(getBaseUrl()).toBe('https://env.example.com');

		vi.stubEnv('ECOPAGES_BASE_URL', '');
		await finalize();
		expect(getBaseUrl()).toBe('http://localhost:3000');
	});

	test('should default absolutePaths.config to eco.config.ts in rootDir', async () => {
		const config = await finalize();
		expect(config.absolutePaths.config).toBe(path.resolve('/project', 'eco.config.ts'));
	});

	test('should honor configFilePath for absolutePaths.config', async () => {
		const config = await finalizeEcoPagesConfig(
			{ rootDir: '/project' },
			{ configFilePath: '/project/config/eco.staging.ts' },
		);

		expect(config.absolutePaths.config).toBe(path.resolve('/project/config/eco.staging.ts'));
	});

	test('should resolve a relative rootDir against cwd', async () => {
		const config = await finalizeEcoPagesConfig({ rootDir: 'app' }, { cwd: '/workspace' });
		expect(config.rootDir).toBe(path.resolve('/workspace', 'app'));
	});

	test('should create a dedicated build adapter per app config', async () => {
		const config = await finalize();
		const runtime = requireAppRuntime(config);

		expect(runtime.build!.buildAdapter).toBeInstanceOf(RolldownBuildAdapter);
		expect(runtime.build!.buildManifest.server).toHaveLength(0);
		expect(runtime.build!.buildManifest.browser).toHaveLength(0);
		expect(runtime).not.toHaveProperty('entrypointDependencyGraph');
	});

	test('should finalize processor and integration manifest contributions during config build', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-finalize-config-')));
		const processorRuntimePlugin = { name: 'processor-runtime-plugin', setup() {} };
		const processorBrowserPlugin = { name: 'processor-browser-plugin', setup() {} };
		const integrationRuntimePlugin = { name: 'integration-runtime-plugin', setup() {} };
		const integrationBrowserPlugin = { name: 'integration-browser-plugin', setup() {} };

		const processor = new (class extends Processor {
			override plugins(): EcoBuildPlugin[] {
				return [processorRuntimePlugin, processorBrowserPlugin];
			}
			override async setup(): Promise<void> {}
		})({ name: 'test-processor' });

		const integration = new (class extends TestIntegrationPlugin {
			override plugins() {
				return [integrationRuntimePlugin, integrationBrowserPlugin];
			}
		})(testIntegrationConfig({ name: 'test-integration', extensions: ['.test'], renderer: TestStringRenderer }));

		try {
			const config = await finalize({
				baseUrl: 'https://example.com',
				rootDir,
				processors: [processor],
				integrations: [integration],
			});

			const contributed = [
				processorRuntimePlugin,
				processorBrowserPlugin,
				integrationRuntimePlugin,
				integrationBrowserPlugin,
			].map((plugin) => plugin.name);
			const manifest = requireBuildRuntime(config).buildManifest;
			expect(manifest.server.map((plugin) => plugin.name)).toEqual(contributed);
			expect(manifest.browser.map((plugin) => plugin.name)).toEqual(contributed);
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	test.each(['layoutsDir', 'componentsDir'] as const)(
		'fails loudly when the config still sets %s',
		async (option) => {
			const removed = { [option]: 'custom' } as unknown as EcoPagesUserConfig;

			await expect(finalize(removed)).rejects.toThrow(`The ${option} option was removed`);
			await expect(finalize(removed)).rejects.toThrow(`Delete ${option} from the config`);
		},
	);

	test('layoutsDir and componentsDir are not user config options', () => {
		expectTypeOf<EcoPagesUserConfig>().not.toHaveProperty('layoutsDir');
		expectTypeOf<EcoPagesUserConfig>().not.toHaveProperty('componentsDir');
	});

	test('should set custom directories', async () => {
		const config = await finalize({
			srcDir: 'custom-src',
			pagesDir: 'custom-pages',
			includesDir: 'custom-includes',
			publicDir: 'custom-public',
			distDir: 'custom-dist',
			workDir: 'custom-work',
		});

		expect(config.srcDir).toBe('custom-src');
		expect(config.pagesDir).toBe('custom-pages');
		expect(config.includesDir).toBe('custom-includes');
		expect(config.publicDir).toBe('custom-public');
		expect(config.distDir).toBe('custom-dist');
		expect(config.workDir).toBe('custom-work');
		expect(config.absolutePaths.workDir).toBe(path.resolve('/project', 'custom-work'));
	});

	test('should derive semantic html, 404, and 500 template paths', async () => {
		vi.spyOn(fileSystem, 'exists').mockImplementation((candidate) => {
			return (
				candidate === path.resolve('/project', 'src', 'includes', 'html.test1') ||
				candidate === path.resolve('/project', 'src', 'pages', '404.test2') ||
				candidate === path.resolve('/project', 'src', 'pages', '500.test2')
			);
		});

		const config = await finalize({
			integrations: [createMockIntegration('test-integration', ['.test1', '.test2'])],
		});

		expect(config.absolutePaths.htmlTemplatePath).toBe(path.resolve('/project', 'src', 'includes', 'html.test1'));
		expect(config.absolutePaths.error404TemplatePath).toBe(path.resolve('/project', 'src', 'pages', '404.test2'));
		expect(config.absolutePaths.error500TemplatePath).toBe(path.resolve('/project', 'src', 'pages', '500.test2'));
	});

	test('should throw for duplicate semantic html templates', async () => {
		vi.spyOn(fileSystem, 'exists').mockImplementation((candidate) => {
			return (
				candidate === path.resolve('/project', 'src', 'includes', 'html.test1') ||
				candidate === path.resolve('/project', 'src', 'includes', 'html.test2')
			);
		});

		await expect(
			finalize({ integrations: [createMockIntegration('test-integration', ['.test1', '.test2'])] }),
		).rejects.toThrow('Multiple html templates found');
	});

	test('should set sitemap with defaults merged', async () => {
		const config = await finalize({ sitemap: { enabled: true, extraUrls: ['/rss.xml'] } });

		expect(config.sitemap).toEqual({
			enabled: true,
			fileName: 'sitemap.xml',
			extraUrls: ['/rss.xml'],
			exclude: [],
		});
	});

	test('should default sitemap to disabled', async () => {
		const config = await finalize();
		expect(config.sitemap).toEqual({
			enabled: false,
			fileName: 'sitemap.xml',
			extraUrls: [],
			exclude: [],
		});
	});

	test('should set integrations', async () => {
		const integrations: IntegrationPlugin[] = [createMockIntegration('test-integration', ['.test'])];
		const config = await finalize({ integrations });

		expect(config.integrations.map((integration) => integration.name)).toEqual(['test-integration', 'html-pages']);
		expect(config.integrations[0]).toBe(integrations[0]);
	});

	test('defaults the metadata title and description and keeps the user fields', async () => {
		expect((await finalize()).defaultMetadata).toEqual({
			title: 'Ecopages',
			description: 'This is a static site generated with Ecopages',
		});
		expect(
			(await finalize({ defaultMetadata: { title: 'Mine', description: 'Mine too', image: '/og.png' } }))
				.defaultMetadata,
		).toEqual({
			title: 'Mine',
			description: 'Mine too',
			image: '/og.png',
		});
	});

	test('should derive absolutePaths correctly', async () => {
		const config = await finalize({ srcDir: 'custom-src', pagesDir: 'custom-pages' });

		expect(config.absolutePaths.srcDir).toBe(path.resolve('/project', 'custom-src'));
		expect(config.absolutePaths.pagesDir).toBe(path.resolve('/project', 'custom-src', 'custom-pages'));
	});

	test('should derive templatesExt correctly', async () => {
		const config = await finalize({
			integrations: [
				createMockIntegration('test-integration', ['.test1']),
				createMockIntegration('test-integration-2', ['.test2', '.test3']),
			],
		});

		expect(config.templatesExt).toEqual(['.test1', '.test2', '.test3', '.html']);
	});

	test('registers only the HTML Pages Integration when the config declares none', async () => {
		const config = await finalize({ integrations: undefined });

		expect(config.integrations.map((integration) => integration.name)).toEqual(['html-pages']);
		expect(config.templatesExt).toEqual(['.html']);
		expect(config.absolutePaths.htmlTemplatePath).toBe(path.resolve('/project', 'src', 'includes', 'html.html'));
		expect(config.absolutePaths.error404TemplatePath).toBe(path.resolve('/project', 'src', 'pages', '404.html'));
		expect(config.absolutePaths.error500TemplatePath).toBe(path.resolve('/project', 'src', 'pages', '500.html'));
	});

	test('takes the templates the build recorded beside the server graph a start runs, and reads no source', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-semantic-from-graph-')));
		try {
			const serverDir = path.join(rootDir, 'release/server');
			fs.mkdirSync(serverDir, { recursive: true });
			fs.writeFileSync(
				path.join(serverDir, 'server-modules.json'),
				`${JSON.stringify({
					version: 3,
					modules: { 'src/shell/frame.kita.tsx': 'frame.mjs', 'src/pages/404.html': '404-html.json' },
					templates: {
						html: { filePath: 'src/includes/html.kita.tsx', sourceKey: 'src/shell/frame.kita.tsx' },
						404: { filePath: 'src/pages/404.html', sourceKey: 'src/pages/404.html' },
					},
				})}\n`,
			);
			fs.mkdirSync(path.join(rootDir, 'src/includes'), { recursive: true });
			fs.writeFileSync(path.join(rootDir, 'src/includes/html.html'), '<html></html>');
			const sourceReads = (['exists', 'existsAsync', 'readFileSync', 'realpath', 'stat', 'readdir'] as const).map(
				(method) => vi.spyOn(fileSystem, method),
			);

			const config = finalizeServeConfig(serveConfigOf(createMockIntegration('kitajs', ['.kita.tsx'])), {
				serverGraph: { dir: serverDir, cwd: rootDir },
			});

			expect(config.absolutePaths.htmlTemplatePath).toBe(path.join(rootDir, 'src/includes/html.kita.tsx'));
			expect(config.absolutePaths.error404TemplatePath).toBe(path.join(rootDir, 'src/pages/404.html'));
			expect(config.absolutePaths.error500TemplatePath).toBe(path.join(rootDir, 'src/pages/500.kita.tsx'));
			expect(
				sourceReads
					.flatMap((spy) => spy.mock.calls.map(([file]) => String(file)))
					.filter((file) => file.startsWith(path.join(rootDir, 'src'))),
			).toEqual([]);
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	test('takes no template from a map an earlier version wrote beside the server graph', async () => {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-semantic-stale-map-')));
		try {
			const serverDir = path.join(rootDir, 'dist/server');
			fs.mkdirSync(serverDir, { recursive: true });
			fs.writeFileSync(
				path.join(serverDir, 'server-modules.json'),
				`${JSON.stringify({ modules: { 'src/pages/404.html': '404-html.json' }, templates: { 404: { filePath: 'src/pages/404.html', sourceKey: 'src/pages/404.html' } } })}\n`,
			);

			const config = finalizeServeConfig(serveConfigOf(createMockIntegration('kitajs', ['.kita.tsx'])), {
				serverGraph: { dir: serverDir, cwd: rootDir },
			});

			expect(config.absolutePaths.error404TemplatePath).toBe(path.join(rootDir, 'src/pages/404.kita.tsx'));
		} finally {
			fs.rmSync(rootDir, { recursive: true, force: true });
		}
	});

	test('leaves .html to a user Integration that owns it', async () => {
		const htmlIntegration = createMockIntegration('custom-html', ['.html']);
		const config = await finalize({ integrations: [htmlIntegration] });

		expect(config.integrations).toEqual([htmlIntegration]);
		expect(config.templatesExt).toEqual(['.html']);
	});

	test('should throw error for duplicate integration names', async () => {
		const integrations: IntegrationPlugin[] = [
			createMockIntegration('test-integration', ['.test1']),
			createMockIntegration('test-integration', ['.test2']),
		];
		await expect(finalize({ integrations })).rejects.toThrow(
			'Integration names must be unique: "test-integration" is registered twice.',
		);
	});

	test('should explain a clash with the built-in html-pages Integration', async () => {
		await expect(finalize({ integrations: [createMockIntegration('html-pages', ['.custom'])] })).rejects.toThrow(
			'Core registers "html-pages" for .html Pages unless an Integration owns .html; rename yours.',
		);
	});

	test('should throw error for duplicate integration extensions', async () => {
		const integrations: IntegrationPlugin[] = [
			createMockIntegration('test-integration-1', ['.test']),
			createMockIntegration('test-integration-2', ['.test']),
		];
		await expect(finalize({ integrations })).rejects.toThrow(
			'Integration extensions must be unique: ".test" is registered by more than one Integration.',
		);
	});

	test.each([['.api.ts'], ['.api.tsx'], ['.file.ts'], ['.server.tsx'], ['.script.ts']])(
		'rejects an Integration that registers the role suffix %p',
		async (extension) => {
			await expect(finalize({ integrations: [createMockIntegration('mine', [extension])] })).rejects.toThrow(
				`Integration "mine" registers "${extension}", which is reserved for role files: .api.ts, .api.tsx, .api.js, .api.jsx, .file.ts, .file.tsx, .file.js, .file.jsx, .server.ts, .server.tsx, .server.js, .server.jsx, .script.ts, .script.tsx, .script.js, .script.jsx.`,
			);
		},
	);

	test("defaults build.output to 'auto' and rejects any value but 'auto' or 'static'", async () => {
		expect((await finalize({})).build.output).toBe('auto');
		await expect(finalize({ build: { output: 'server' as never } })).rejects.toThrow(
			`build.output must be 'auto' or 'static', got "server".`,
		);
	});

	test('fails loudly when the config still sets build.pageFormat', async () => {
		const removed = { build: { pageFormat: 'directory' } } as unknown as EcoPagesUserConfig;

		await expect(finalize(removed)).rejects.toThrow('The build.pageFormat option was removed');
		await expect(finalize(removed)).rejects.toThrow('Delete build.pageFormat from the config');
	});

	test('accepts an Integration that registers .tsx, the ending of .api.tsx', async () => {
		const config = await finalize({ integrations: [createMockIntegration('mine', ['.tsx'])] });

		expect(config.templatesExt).toEqual(['.tsx', '.html']);
	});

	test('should reject an already finalized config and the old loaded-config argument', async () => {
		const finalized = await finalize();

		await expect(finalizeEcoPagesConfig(finalized as unknown as EcoPagesUserConfig)).rejects.toThrow(
			'received an already finalized app config',
		);
		await expect(
			finalizeEcoPagesConfig({ config: {}, configFilePath: '/project/eco.config.ts' } as EcoPagesUserConfig),
		).rejects.toThrow('takes the user config first');
	});

	test('should throw for duplicate processor and loader names', async () => {
		const processor = new (class extends Processor {
			override async setup(): Promise<void> {}
		})({ name: 'twice' });
		const loader = { name: 'twice', setup() {} };

		await expect(finalize({ processors: [processor, processor] })).rejects.toThrow(
			'Processor with name "twice" already exists',
		);
		await expect(finalize({ loaders: [loader, loader] })).rejects.toThrow(
			'Loader with name "twice" already exists',
		);
	});

	test('should reject a second Processor that declares a stylesheet capability, naming both', async () => {
		class StylesheetProcessor extends Processor {
			override async setup(): Promise<void> {}
		}
		const create = (name: string) =>
			new StylesheetProcessor({ name, capabilities: [{ kind: 'stylesheet', extensions: ['*.css'] }] });
		const images = new StylesheetProcessor({ name: 'images', capabilities: [{ kind: 'image' }] });

		await expect(finalize({ processors: [create('postcss'), images, create('sass')] })).rejects.toThrow(
			'Only one Processor may declare a stylesheet capability, but "postcss" and "sass" both do.',
		);
		await expect(finalize({ processors: [create('postcss'), images] })).resolves.toBeDefined();
	});

	test('should only log mixed JSX engine guidance at debug level when both kitajs and react are enabled', async () => {
		const integrations: IntegrationPlugin[] = [
			createMockIntegration('kitajs', ['.kita.tsx']),
			createMockIntegration('react', ['.tsx']),
		];
		const debugSpy = vi.spyOn(appLogger, 'debug').mockReturnValue(appLogger);

		await expect(finalize({ integrations })).resolves.toBeDefined();

		expect(debugSpy).toHaveBeenCalledWith(
			expect.stringContaining('Both kitajs and react integrations are enabled'),
		);
		debugSpy.mockRestore();
	});

	test('leaves robotsTxt unset when the user config sets none, so the build can tell a default from a configured one', async () => {
		const config = await finalize({});

		expect(config.robotsTxt).toBeUndefined();
	});

	test('carries watch, prewarm, robots and cache fields through unchanged', async () => {
		const robotsTxt = { preferences: { '*': ['/private'], Googlebot: ['/public'] } };
		const cache: EcoPagesUserConfig['cache'] = {
			defaultStrategy: { revalidate: 3600, tags: ['default'] },
			enabled: true,
		};
		const config = await finalize({
			additionalWatchPaths: ['/additional-path'],
			devPrewarmPaths: ['/'],
			robotsTxt,
			cache,
		});

		expect(config).toMatchObject({
			additionalWatchPaths: ['/additional-path'],
			devPrewarmPaths: ['/'],
			robotsTxt,
			cache,
		});
	});
});

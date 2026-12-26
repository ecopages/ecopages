import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { SERVE_CONFIG_FIELDS } from '../deployment/serve-config.ts';
import { loadEcoPagesConfig } from '../config/load-eco-config.ts';
import { finalizeServeConfig } from '../config/assembly/finalize-serve-config.ts';
import { DeclaringProcessor } from '../__fixtures__/stylesheets/declaring-processor.ts';
import { AssetFactory } from '../assets/asset-processing-service/asset.factory.ts';
import { getStylesheetKinds } from '../plugins/stylesheet-kinds.ts';
import { findConsecutivePlainStylesheets } from '../route-renderer/page-loading/page-dependency-bundling.ts';
import { createServeConfigData, createServeConfigSource } from './serve-config-projection.ts';

const kitchenSinkDir = path.resolve(
	path.dirname(path.fromFileUrl(import.meta.url)),
	'../../../../playground/kitchen-sink',
);

/** An app config with one Integration whose serve half takes `options`, and the given config fields. */
function appConfigWith(options: unknown, fields: Partial<EcoPagesAppConfig> = {}): EcoPagesAppConfig {
	return {
		rootDir: '/app',
		integrations: [{ name: 'probe', serve: { module: '@ecopages/probe/serve', options } }],
		processors: new Map(),
		build: { standalone: {}, output: 'auto' },
		...fields,
	} as unknown as EcoPagesAppConfig;
}

describe('createServeConfigData and createServeConfigSource', () => {
	it("project kitchen-sink's finalized config into static ./serve imports and JSON data with no build-only field", async () => {
		const appConfig = await loadEcoPagesConfig({
			cwd: kitchenSinkDir,
			configFile: path.join(kitchenSinkDir, 'eco.config.ts'),
		});

		const data = createServeConfigData(appConfig, path.join(kitchenSinkDir, 'dist/server'));
		const source = createServeConfigSource(data);

		expect(data.rootFromGraph).toBe('../..');
		expect(data.integrations.map(({ module }) => module)).toEqual(
			appConfig.integrations.map(({ serve }) => serve.module),
		);
		expect(data.integrations.map(({ module }) => module).sort()).toEqual([
			'@ecopages/core/html-pages/serve',
			'@ecopages/ecopages-jsx/serve',
			'@ecopages/kitajs/serve',
			'@ecopages/lit/serve',
			'@ecopages/mdx/serve',
			'@ecopages/react/serve',
			'@ecopages/solid/serve',
		]);
		expect(JSON.parse(JSON.stringify(data))).toEqual(data);
		expect(
			Object.keys(data).filter(
				(key) =>
					!['rootFromGraph', 'integrations', 'stylesheets', 'sitemapPath', 'publicErrorPages'].includes(key),
			),
		).toEqual(SERVE_CONFIG_FIELDS.filter((field) => appConfig[field] !== undefined));
		for (const buildField of [
			'processors',
			'loaders',
			'robotsTxt',
			'sitemap',
			'devToolbar',
			'serverFiles',
			'additionalWatchPaths',
			'devPrewarmPaths',
			'build',
			'distDir',
		]) {
			expect(data).not.toHaveProperty(buildField);
		}

		const imports = source.split('\n').filter((line) => line.startsWith('import '));
		expect(imports).toEqual(
			data.integrations
				.map(({ module }) => module)
				.filter((module, index, modules) => modules.indexOf(module) === index)
				.map((module, index) => `import { createServeIntegration as i${index} } from "${module}";`),
		);
		expect(source).not.toMatch(/import\(|require\(/u);
	});

	it('records the sitemap Site Path, which a start reads in place of the build-only sitemap config', () => {
		const source = createServeConfigSource(
			createServeConfigData(appConfigWith({}, { sitemapPath: '/map.xml' }), '/app/dist/server'),
		);

		expect(source).toContain('"sitemapPath": "/map.xml",');
	});

	it('records the semantic error statuses whose public file the build kept, which a start has no public/ to read', () => {
		const publicDir = mkdtempSync(path.join(tmpdir(), 'ecopages-serve-config-public-'));
		onTestFinished(() => rmSync(publicDir, { recursive: true, force: true }));
		writeFileSync(path.join(publicDir, '404.html'), 'public 404');
		writeFileSync(path.join(publicDir, '418.html'), 'not a semantic status');
		const data = createServeConfigData(
			appConfigWith({}, { absolutePaths: { publicDir } as EcoPagesAppConfig['absolutePaths'] }),
			'/app/dist/server',
		);

		expect(data.publicErrorPages).toEqual([404]);
		expect(createServeConfigSource(data)).toContain('"publicErrorPages": JSON.parse("[404]"),');
	});

	it('records maxRequestBodySize Infinity as the number it is', () => {
		const source = createServeConfigSource(
			createServeConfigData(appConfigWith({}, { maxRequestBodySize: Infinity }), '/app/dist/server'),
		);

		expect(source).toContain('"maxRequestBodySize": Infinity,');
	});

	it('records maxWebSocketMessageSize, Infinity included', () => {
		const record = (maxWebSocketMessageSize: number) =>
			createServeConfigSource(
				createServeConfigData(appConfigWith({}, { maxWebSocketMessageSize }), '/app/dist/server'),
			);

		expect(record(2048)).toContain('"maxWebSocketMessageSize": 2048,');
		expect(record(Infinity)).toContain('"maxWebSocketMessageSize": Infinity,');
	});

	it('loads a __proto__ key in serve options and serve fields back as an own property', async () => {
		const withProtoKey = () =>
			JSON.parse('{"__proto__": {"polluted": true}, "kept": 1}') as Record<string, unknown>;
		const probe = `data:text/javascript,${encodeURIComponent('export const createServeIntegration = (options) => options;')}`;
		const appConfig = appConfigWith(withProtoKey(), { defaultMetadata: withProtoKey() } as never);
		appConfig.integrations[0]!.serve.module = probe;

		const source = createServeConfigSource(createServeConfigData(appConfig, '/app/dist/server'));
		const serveConfig = (await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`)) as {
			data: { defaultMetadata: Record<string, unknown> };
			default: () => { integrations: Record<string, unknown>[] };
		};

		for (const loaded of [serveConfig.default().integrations[0]!, serveConfig.data.defaultMetadata]) {
			expect(Object.getPrototypeOf(loaded)).toBe(Object.prototype);
			expect(Object.hasOwn(loaded, '__proto__')).toBe(true);
			expect(loaded).toEqual(withProtoKey());
		}
	});

	it.each([
		{
			problem: 'a function',
			options: { router: { onNavigate: () => {} } },
			message: 'options.router.onNavigate is a function',
		},
		{
			problem: 'a class instance',
			options: { origin: new URL('https://shop.example') },
			message: 'options.origin is an instance of URL',
		},
		{ problem: 'a symbol', options: { tag: Symbol('tag') }, message: 'options.tag is a symbol' },
		{
			problem: 'an undefined array item',
			options: { list: ['a', undefined] },
			message: 'options.list[1] is undefined',
		},
		{ problem: 'a number that is not finite', options: { timeout: Number.NaN }, message: 'options.timeout is NaN' },
	])('fails naming the Integration and the key path when serve options hold $problem', ({ options, message }) => {
		expect(() => createServeConfigData(appConfigWith(options), '/app/dist/server')).toThrow(
			`Integration "probe" declares serve options that are not JSON: ${message}.`,
		);
	});

	it('fails naming the key path when serve options hold a cycle', () => {
		const options: Record<string, unknown> = { nested: {} };
		(options.nested as Record<string, unknown>).back = options;

		expect(() => createServeConfigData(appConfigWith(options), '/app/dist/server')).toThrow(
			'Integration "probe" declares serve options that are not JSON: options.nested.back refers back to an object that holds it.',
		);
	});

	it('fails naming the config option when a serve field is not JSON', () => {
		expect(() =>
			createServeConfigData(appConfigWith({}, { headers: { build: () => 'x' } } as never), '/app/dist/server'),
		).toThrow('The config option headers.build is a function.');
	});

	it('leaves out an undefined property, as JSON does', () => {
		const data = createServeConfigData(appConfigWith({ unset: undefined, kept: 1 }), '/app/dist/server');

		expect(data.integrations[0]!.options).toEqual({ unset: undefined, kept: 1 });
		expect(JSON.parse(JSON.stringify(data.integrations[0]!.options))).toEqual({ kept: 1 });
	});

	it('records the stylesheet kinds of the Processors, so a start, with none, classifies stylesheets as the build did', () => {
		const build = appConfigWith({}, { processors: new Map([['declaring', new DeclaringProcessor()]]) });
		const data = createServeConfigData(build, '/app/dist/server');
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-serve-kinds-')));
		onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
		const start = finalizeServeConfig(
			{ data: { ...JSON.parse(JSON.stringify(data)), integrations: [] }, integrations: [] },
			{ serverGraph: { dir: path.join(rootDir, 'dist/server'), cwd: rootDir } },
		);
		const stylesheets = ['card.module.scss', 'panel.module.scss'].map((file) =>
			AssetFactory.createFileStylesheet({ filepath: `/app/src/${file}`, attributes: { rel: 'stylesheet' } }),
		);

		expect(start.processors.size).toBe(0);
		expect(findConsecutivePlainStylesheets(stylesheets, getStylesheetKinds(start))).toEqual(
			findConsecutivePlainStylesheets(stylesheets, getStylesheetKinds(build)),
		);
		expect(getStylesheetKinds(start).extensions).toEqual(['.css', '.scss']);
	});
});

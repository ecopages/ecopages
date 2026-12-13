import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createHostPolicy } from '../../adapters/shared/http/host-policy.ts';
import { testIntegrationConfig, TestStringRenderer } from '../../__fixtures__/test-integration.ts';
import { MISSING_BUILD_RUNTIME, requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import type { ServeConfig, ServeConfigData } from '../../deployment/serve-config.ts';
import { finalizeServeConfig, resolveServeConfig } from './finalize-serve-config.ts';
import { describeStylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import { BASE_PATH_ENV, BASE_URL_ENV, getBasePath, getBaseUrl } from '../../utils/base-path.ts';
import { getPageFormat, PAGE_FORMAT_ENV } from '../../utils/page-format.ts';

vi.mock('../../build/rolldown/rolldown-build-adapter.ts', () => {
	throw new Error('Serve finalization imported the Rolldown build adapter.');
});
vi.mock('../../build/rolldown/rolldown-module-id.ts', () => {
	throw new Error('Serve finalization imported the Rolldown module ids.');
});
vi.mock('../config-module-files.ts', () => {
	throw new Error('Serve finalization imported the config module scan.');
});

const { serve, serveIntegration } = testIntegrationConfig({
	name: 'serve-test',
	extensions: ['.serve.ts'],
	renderer: TestStringRenderer,
});

/** The serve config of an app at `rootDir` whose graph lies in `dist/server`, as `eco.serve.mjs` returns it. */
const serveConfigOf = (fields: Partial<ServeConfigData> = {}): ServeConfig => ({
	data: {
		rootFromGraph: '../..',
		integrations: [serve],
		stylesheets: describeStylesheetKinds(),
		sitemapPath: null,
		pageFormat: 'directory',
		...fields,
	},
	integrations: [serveIntegration],
});

describe('finalizeServeConfig', () => {
	let rootDir: string;
	let serverGraph: { dir: string; cwd: string };

	beforeEach(() => {
		rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-serve-config-'))));
		serverGraph = { dir: path.join(rootDir, 'dist/server'), cwd: '../..' };
		fs.mkdirSync(serverGraph.dir, { recursive: true });
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		fs.rmSync(rootDir, { recursive: true, force: true });
	});

	test('finalizes the serve halves into a runtime with no build state, laid out from the graph', () => {
		const config = finalizeServeConfig(serveConfigOf({ srcDir: 'app' }), { serverGraph });

		expect(requireAppRuntime(config).build).toBeNull();
		expect(requireAppRuntime(config).pageBrowserGraphSession).toBeDefined();
		expect(config.integrations.map(({ name, serve }) => [name, serve.module])).toEqual([
			['serve-test', 'test:serve-test'],
		]);
		expect(config.integrations[0]!.serveIntegration).toBe(serveIntegration);
		expect(config.processors.size).toBe(0);
		expect(config.loaders.size).toBe(0);
		expect(config.rootDir).toBe(rootDir);
		expect(config.absolutePaths.srcDir).toBe(path.join(rootDir, 'app'));
		expect(config.absolutePaths.distDir).toBe(path.join(rootDir, 'dist/client'));
	});

	test('build code fails on a runtime finalized from a serve config, naming the missing build runtime', () => {
		const config = finalizeServeConfig(serveConfigOf(), { serverGraph });

		expect(() => requireBuildRuntime(config)).toThrow(MISSING_BUILD_RUNTIME);
	});

	test('ECOPAGES_BASE_URL overrides the recorded baseUrl at a start, for getBaseUrl() and the hosts it answers', () => {
		vi.stubEnv(BASE_URL_ENV, undefined);
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://shop.example');

		const started = finalizeServeConfig(serveConfigOf({ baseUrl: 'https://built.example' }), { serverGraph });

		expect(started.baseUrl).toBe('https://shop.example');
		expect(getBaseUrl()).toBe('https://shop.example');
		const hosts = createHostPolicy({
			allowedHosts: started.allowedHosts,
			baseUrl: started.baseUrl,
			development: false,
		});
		expect(hosts.allows('shop.example')).toBe(true);
		expect(hosts.allows('built.example')).toBe(false);
	});

	test('restores the recorded basePath, which ECOPAGES_BASE_URL never changes, and sets it on the process', () => {
		vi.stubEnv(BASE_PATH_ENV, undefined);
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://shop.example');

		const started = finalizeServeConfig(serveConfigOf({ baseUrl: 'https://built.example', basePath: '/sub' }), {
			serverGraph,
		});

		expect(started.basePath).toBe('/sub');
		expect(getBasePath()).toBe('/sub');
	});

	test('sets the recorded baseUrl on the process when ECOPAGES_BASE_URL is unset', () => {
		vi.stubEnv(BASE_URL_ENV, undefined);
		vi.stubEnv('ECOPAGES_BASE_URL', '');

		finalizeServeConfig(serveConfigOf({ baseUrl: 'https://built.example' }), { serverGraph });

		expect(getBaseUrl()).toBe('https://built.example');
	});

	test('restores the sitemap Site Path the build recorded, since a start has no sitemap config', () => {
		const started = finalizeServeConfig(serveConfigOf({ sitemapPath: '/sitemap-index.xml' }), { serverGraph });

		expect(started.sitemap.enabled).toBe(false);
		expect(started.sitemapPath).toBe('/sitemap-index.xml');
	});

	test('restores the recorded page format and sets it on the process', () => {
		vi.stubEnv(PAGE_FORMAT_ENV, 'directory');

		const started = finalizeServeConfig(serveConfigOf({ pageFormat: 'file' }), { serverGraph });

		expect(started.build.pageFormat).toBe('file');
		expect(getPageFormat()).toBe('file');
	});
});

describe('resolveServeConfig', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	test.each([
		{ sitemap: undefined, expected: null },
		{ sitemap: { enabled: false, fileName: 'map.xml' }, expected: null },
		{ sitemap: { enabled: true }, expected: '/sitemap.xml' },
		{ sitemap: { enabled: true, fileName: 'map.xml' }, expected: '/map.xml' },
		{ sitemap: { enabled: true, fileName: '/maps/map#1.xml' }, expected: '/maps/map%231.xml' },
	])('derives the sitemap Site Path from $sitemap', ({ sitemap, expected }) => {
		expect(resolveServeConfig({ rootDir: '/project', sitemap }).sitemapPath).toBe(expected);
	});

	test('ECOPAGES_BASE_URL only fills in a baseUrl the config leaves unset outside a server graph', () => {
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://shop.example');

		expect(resolveServeConfig({ rootDir: '/project', baseUrl: 'https://built.example' }).baseUrl).toBe(
			'https://built.example',
		);
		expect(resolveServeConfig({ rootDir: '/project' }).baseUrl).toBe('https://shop.example');
	});

	test.each([
		{
			set: 'the config',
			baseUrl: 'https://built.example',
			env: '',
			expected: 'https://built.example',
			fallback: false,
		},
		{
			set: 'ECOPAGES_BASE_URL',
			baseUrl: undefined,
			env: 'https://shop.example',
			expected: 'https://shop.example',
			fallback: false,
		},
		{ set: 'nothing', baseUrl: undefined, env: '', expected: 'http://localhost:3000', fallback: true },
	])('marks baseUrl as the fallback only when nothing sets it: $set', ({ baseUrl, env, expected, fallback }) => {
		vi.stubEnv('ECOPAGES_BASE_URL', env);

		expect(resolveServeConfig({ rootDir: '/project', baseUrl })).toMatchObject({
			baseUrl: expected,
			baseUrlFromDefault: fallback,
		});
	});
});

describe('resolveServeConfig basePath and baseUrl', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	test('normalizes basePath and defaults it to the origin root', () => {
		expect(resolveServeConfig({ rootDir: '/project' }).basePath).toBe('');
		expect(resolveServeConfig({ rootDir: '/project', basePath: '/' }).basePath).toBe('');
		expect(resolveServeConfig({ rootDir: '/project', basePath: 'docs/' }).basePath).toBe('/docs');
	});

	test('rejects a basePath segment it cannot serve', () => {
		expect(() => resolveServeConfig({ rootDir: '/project', basePath: '/a/../b' })).toThrow('segment ".."');
	});

	test('rejects a basePath inside a root folder of the dev server endpoints', () => {
		expect(() => resolveServeConfig({ rootDir: '/project', basePath: '/assets' })).toThrow(
			'Invalid basePath "/assets": it cannot start with "/assets", where the dev server answers its own endpoints.',
		);
	});

	test('accepts a baseUrl origin with or without a trailing slash', () => {
		expect(resolveServeConfig({ rootDir: '/project', baseUrl: 'https://example.test/' }).baseUrl).toBe(
			'https://example.test/',
		);
	});

	test('rejects a baseUrl with a path and points at basePath', () => {
		expect(() => resolveServeConfig({ rootDir: '/project', baseUrl: 'https://example.test/sub/' })).toThrow(
			'baseUrl must be an origin, received "https://example.test/sub/"; put "/sub" in basePath.',
		);
	});

	test('rejects a path, query or hash that ECOPAGES_BASE_URL brings', () => {
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://example.test/sub');
		expect(() => resolveServeConfig({ rootDir: '/project' })).toThrow('put "/sub" in basePath');
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://example.test/?x=1');
		expect(() => resolveServeConfig({ rootDir: '/project' })).toThrow('baseUrl must be an origin');
	});

	test('rejects a baseUrl with credentials, which is not an origin', () => {
		expect(() => resolveServeConfig({ rootDir: '/project', baseUrl: 'https://user:secret@example.test' })).toThrow(
			'baseUrl must be an origin, received "https://user:secret@example.test".',
		);
	});

	test('rejects a baseUrl that is not http(s)', () => {
		expect(() => resolveServeConfig({ rootDir: '/project', baseUrl: 'example.test' })).toThrow(
			'baseUrl must be an http(s) origin',
		);
	});
});

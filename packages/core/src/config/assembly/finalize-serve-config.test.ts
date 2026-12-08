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
	data: { rootFromGraph: '../..', integrations: [serve], stylesheets: describeStylesheetKinds(), ...fields },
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

	test('ECOPAGES_BASE_URL overrides the recorded baseUrl at a start, for the hosts it answers too', () => {
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://shop.example');

		const started = finalizeServeConfig(serveConfigOf({ baseUrl: 'https://built.example' }), { serverGraph });

		expect(started.baseUrl).toBe('https://shop.example');
		const hosts = createHostPolicy({
			allowedHosts: started.allowedHosts,
			baseUrl: started.baseUrl,
			development: false,
		});
		expect(hosts.allows('shop.example')).toBe(true);
		expect(hosts.allows('built.example')).toBe(false);
	});
});

describe('resolveServeConfig', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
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

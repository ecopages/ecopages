import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, test, vi } from 'vitest';
import { createHostPolicy } from '../../adapters/shared/http/host-policy.ts';
import { testIntegration, TestStringRenderer } from '../../__fixtures__/test-integration.ts';
import { MISSING_BUILD_RUNTIME, requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import { finalizeServeConfig } from './finalize-serve-config.ts';

vi.mock('../../build/rolldown/rolldown-build-adapter.ts', () => {
	throw new Error('Serve finalization imported the Rolldown build adapter.');
});
vi.mock('../../build/rolldown/rolldown-module-id.ts', () => {
	throw new Error('Serve finalization imported the Rolldown module ids.');
});
vi.mock('../config-module-files.ts', () => {
	throw new Error('Serve finalization imported the config module scan.');
});

const finalize = () =>
	finalizeServeConfig({
		rootDir: '/project',
		integrations: [
			testIntegration({ name: 'serve-test', extensions: ['.serve.ts'], renderer: TestStringRenderer }),
		],
	});

describe('finalizeServeConfig', () => {
	test('finalizes a serve config into a runtime with no build state', async () => {
		const config = await finalize();

		expect(requireAppRuntime(config).build).toBeNull();
		expect(requireAppRuntime(config).pageBrowserGraphSession).toBeDefined();
		expect(config.integrations.map((integration) => integration.name)).toContain('serve-test');
		expect(config.processors.size).toBe(0);
		expect(config.loaders.size).toBe(0);
	});

	test('build code fails on a runtime finalized from a serve config, naming the missing build runtime', async () => {
		const config = await finalize();

		expect(() => requireBuildRuntime(config)).toThrow(MISSING_BUILD_RUNTIME);
	});

	describe('ECOPAGES_BASE_URL', () => {
		const config = (rootDir = '/project') => ({
			rootDir,
			baseUrl: 'https://built.example',
			integrations: [
				testIntegration({ name: 'serve-test', extensions: ['.serve.ts'], renderer: TestStringRenderer }),
			],
		});

		test('only fills in a baseUrl the config leaves unset outside a server graph', async () => {
			vi.stubEnv('ECOPAGES_BASE_URL', 'https://shop.example');

			expect((await finalizeServeConfig(config())).baseUrl).toBe('https://built.example');
			expect(
				(
					await finalizeServeConfig({
						rootDir: '/project',
						integrations: [
							testIntegration({
								name: 'serve-test',
								extensions: ['.serve.ts'],
								renderer: TestStringRenderer,
							}),
						],
					})
				).baseUrl,
			).toBe('https://shop.example');
		});

		test('overrides the recorded baseUrl at a start from a server graph, for the hosts it answers too', async () => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'eco-serve-base-url-')));
			try {
				const serverDir = path.join(rootDir, 'dist/server');
				fs.mkdirSync(serverDir, { recursive: true });
				vi.stubEnv('ECOPAGES_BASE_URL', 'https://shop.example');

				const started = await finalizeServeConfig(config(rootDir), {
					serverGraph: { dir: serverDir, cwd: rootDir },
				});

				expect(started.baseUrl).toBe('https://shop.example');
				const hosts = createHostPolicy({
					allowedHosts: started.allowedHosts,
					baseUrl: started.baseUrl,
					development: false,
				});
				expect(hosts.allows('shop.example')).toBe(true);
				expect(hosts.allows('built.example')).toBe(false);
			} finally {
				fs.rmSync(rootDir, { recursive: true, force: true });
			}
		});
	});
});

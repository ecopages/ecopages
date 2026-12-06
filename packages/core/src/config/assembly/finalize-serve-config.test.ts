import { describe, expect, test, vi } from 'vitest';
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
});

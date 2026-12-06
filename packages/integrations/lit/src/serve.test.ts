import { describe, expect, it, vi } from 'vitest';
import { createTestAppConfig } from '@ecopages/testing';
import { requireAppRuntime } from '@ecopages/core/integration';
import { AssetProcessingService } from '@ecopages/core/integration/build';
import { litPlugin } from './lit.plugin.ts';
import { createServeIntegration, LitRenderer, type LitOptions } from './serve.ts';

describe('Lit serve entry', () => {
	it('is the serve half the main entry composes, with JSON options and the same renderer class', async () => {
		const options = { extensions: ['.lit.tsx', '.lit.ts'] };
		const plugin = litPlugin(options);
		const serve = createServeIntegration(plugin.serve.options as LitOptions);

		expect(plugin.serve).toEqual({ module: '@ecopages/lit/serve', options });
		expect(plugin).toMatchObject({
			extensions: serve.extensions,
			ssrScriptPreload: serve.ssrScriptPreload,
			serverDom: { kind: 'repair' },
		});
		expect(plugin.getIntegrationDependencies()).toEqual(serve.integrationDependencies);

		vi.spyOn(AssetProcessingService.prototype, 'processDependencies').mockResolvedValue([]);
		const appConfig = await createTestAppConfig({ integrations: [plugin] });
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });
		const base = { appConfig, assetResolver: plugin['assetResolver']!, resolvedIntegrationDependencies: [] };

		expect(plugin.getRenderer()).toBeInstanceOf(LitRenderer);
		expect(serve.renderer(base)).toBeInstanceOf(LitRenderer);
	});
});

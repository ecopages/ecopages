import { describe, expect, it } from 'vitest';
import { createTestAppConfig } from '@ecopages/testing';
import { requireAppRuntime } from '@ecopages/core/integration';
import { kitajsPlugin } from './kitajs.plugin.ts';
import { createServeIntegration, KitaRenderer } from './serve.ts';

describe('Kita.js serve entry', () => {
	it('is the serve half the main entry composes, with the same options and renderer class', async () => {
		const options = { extensions: ['.kita.tsx', '.page.kita.tsx'] };
		const plugin = kitajsPlugin(options);
		const serve = createServeIntegration(plugin.serve.options as typeof options);

		expect(plugin.serve).toEqual({ module: '@ecopages/kitajs/serve', options });
		expect(plugin.extensions).toEqual(serve.extensions);

		const appConfig = await createTestAppConfig({ integrations: [plugin] });
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });
		const base = { appConfig, assetResolver: plugin['assetResolver']!, resolvedIntegrationDependencies: [] };

		expect(plugin.getRenderer()).toBeInstanceOf(KitaRenderer);
		expect(serve.renderer(base)).toBeInstanceOf(KitaRenderer);
	});
});

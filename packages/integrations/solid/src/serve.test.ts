import { requireAppRuntime } from '@ecopages/core/integration';
import { createTestAppConfig } from '@ecopages/testing';
import { describe, expect, it } from 'vitest';
import { createServeIntegration, SolidRenderer } from './serve.ts';
import { solidPlugin } from './solid.plugin.ts';

describe('Solid serve entry', () => {
	it('is the serve half the main entry composes, with the same options and renderer class', async () => {
		const options = { extensions: ['.solid.tsx'] };
		const plugin = solidPlugin(options);
		const serve = createServeIntegration(options);

		expect(plugin.serve).toEqual({ module: '@ecopages/solid/serve', options });
		expect(plugin.extensions).toEqual(serve.extensions);
		expect(solidPlugin().extensions).toEqual(['.tsx']);

		const appConfig = await createTestAppConfig({ integrations: [plugin] });
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });

		expect(plugin.getRenderer()).toBeInstanceOf(SolidRenderer);
	});
});

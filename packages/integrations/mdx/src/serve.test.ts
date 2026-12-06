import { describe, expect, it } from 'vitest';
import { createTestAppConfig } from '@ecopages/testing';
import { requireAppRuntime } from '@ecopages/core/integration';
import { mdxPlugin } from './mdx.plugin.ts';
import { createServeIntegration, MDXRenderer, type MdxServeOptions } from './serve.ts';

describe('MDX serve entry', () => {
	it('is the serve half the main entry composes, with JSON options and the same renderer class', async () => {
		const plugin = mdxPlugin({ extensions: ['.mdx', '.md'], compilerOptions: { jsxImportSource: '@kitajs/html' } });
		const serve = createServeIntegration(plugin.serve.options as MdxServeOptions);

		expect(plugin.serve).toEqual({ module: '@ecopages/mdx/serve', options: { extensions: ['.mdx', '.md'] } });
		expect(JSON.parse(JSON.stringify(plugin.serve.options))).toEqual(plugin.serve.options);
		expect(plugin.extensions).toEqual(serve.extensions);

		const appConfig = await createTestAppConfig({ integrations: [plugin] });
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });
		const base = { appConfig, assetResolver: plugin['assetResolver']!, resolvedIntegrationDependencies: [] };

		expect(plugin.getRenderer()).toBeInstanceOf(MDXRenderer);
		expect(serve.renderer(base)).toBeInstanceOf(MDXRenderer);
	});
});

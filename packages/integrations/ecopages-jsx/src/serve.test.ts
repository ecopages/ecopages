import { describe, expect, it } from 'vitest';
import { createTestAppConfig } from '@ecopages/testing';
import { requireAppRuntime } from '@ecopages/core/integration';
import { ecopagesJsxPlugin } from './ecopages-jsx.plugin.ts';
import { createServeIntegration, EcopagesJsxRenderer, type EcopagesJsxServeOptions } from './serve.ts';

describe('Ecopages JSX serve entry', () => {
	it('is the serve half the main entry composes, with JSON options and the same renderer class', async () => {
		const plugin = ecopagesJsxPlugin({
			extensions: ['.eco.tsx'],
			radiant: false,
			mdx: { extensions: ['.docs.mdx'] },
		});
		const serve = createServeIntegration(plugin.serve.options as EcopagesJsxServeOptions);

		expect(plugin.serve).toEqual({
			module: '@ecopages/ecopages-jsx/serve',
			options: { extensions: ['.eco.tsx', '.docs.mdx'], mdxExtensions: ['.docs.mdx'], radiant: false },
		});
		expect(JSON.parse(JSON.stringify(plugin.serve.options))).toEqual(plugin.serve.options);
		expect(plugin).toMatchObject({
			extensions: serve.extensions,
			bundlesPageDependencies: true,
			ssrScriptPreload: undefined,
			serverDom: undefined,
		});

		const appConfig = await createTestAppConfig({ integrations: [plugin] });
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });
		const base = { appConfig, assetResolver: plugin['assetResolver']!, resolvedIntegrationDependencies: [] };

		expect(plugin.getRenderer()).toBeInstanceOf(EcopagesJsxRenderer);
		expect(serve.renderer(base)).toBeInstanceOf(EcopagesJsxRenderer);
	});

	it('preloads ssr scripts and installs the Radiant server DOM only with Radiant', () => {
		const serve = createServeIntegration({});

		expect(serve.ssrScriptPreload).toBe('own');
		expect(serve.serverDom?.kind).toBe('complete');
		expect(serve.integrationDependencies).toHaveLength(1);
	});
});

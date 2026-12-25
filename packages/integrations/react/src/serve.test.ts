import { describe, expect, it } from 'vitest';
import { createTestAppConfig } from '@ecopages/testing';
import { requireAppRuntime } from '@ecopages/core/integration';
import { reactPlugin } from './plugin/react.plugin.ts';
import { createServeIntegration, ReactRenderer, type ReactServeOptions } from './serve.ts';

describe('React serve entry', () => {
	it('is the serve half the main entry composes, with JSON options and the same renderer class', async () => {
		const router = { name: 'eco-router', bootstrap: '@ecopages/react-router/page-bootstrap', options: { a: 1 } };
		const plugin = reactPlugin({ router, mdx: {}, renderTimeoutMs: 5000 });
		const serve = createServeIntegration(plugin.serve.options as ReactServeOptions);

		expect(plugin.serve.module).toBe('@ecopages/react/serve');
		expect(JSON.parse(JSON.stringify(plugin.serve.options))).toEqual({
			extensions: ['.tsx', '.mdx'],
			mdxExtensions: ['.mdx'],
			router,
			renderTimeoutMs: 5000,
		});
		expect(plugin).toMatchObject({ extensions: serve.extensions, bundlesPageDependencies: true });

		const appConfig = await createTestAppConfig({ integrations: [plugin] });
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });
		const base = { appConfig, assetResolver: plugin['assetResolver']!, resolvedIntegrationDependencies: [] };

		const renderer = plugin.getRenderer();
		expect(renderer).toBeInstanceOf(ReactRenderer);
		expect(serve.renderer(base)).toBeInstanceOf(ReactRenderer);
		expect((renderer as ReactRenderer).routerAdapter).toEqual(router);
	});

	it.each([
		['a router', { router: { name: 'my-router', bootstrap: '@my/router/page-bootstrap' } }, true],
		['hydratePages', { hydratePages: true }, true],
		['neither', {}, false],
	])('hydrates Pages by default with %s: %s', async (_name, options, hydrates) => {
		const appConfig = await createTestAppConfig({ integrations: [] });
		const serve = createServeIntegration(options);

		const renderer = serve.renderer({
			appConfig,
			assetResolver: { processDependencies: async () => [] } as never,
			resolvedIntegrationDependencies: [],
		});

		expect((renderer as ReactRenderer).hydratePages).toBe(hydrates);
	});
});

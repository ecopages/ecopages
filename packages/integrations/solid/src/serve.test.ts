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

		expect(plugin.serve).toEqual({ module: '@ecopages/solid/serve', options: { ...options, router: {} } });
		expect(plugin.extensions).toEqual(serve.extensions);
		expect(solidPlugin().extensions).toEqual(['.tsx']);

		const appConfig = await createTestAppConfig({ integrations: [plugin] });
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });

		expect(plugin.getRenderer()).toBeInstanceOf(SolidRenderer);
	});

	it('registers MDX extensions and keeps serve options JSON-serializable when mdx is configured', () => {
		const remarkPlugin = () => () => undefined;
		const plugin = solidPlugin({
			extensions: ['.solid.tsx'],
			mdx: { extensions: ['.solid.mdx'], remarkPlugins: [remarkPlugin] },
		});

		expect(plugin.extensions).toEqual(['.solid.tsx', '.solid.mdx']);
		expect(plugin.serve).toEqual({
			module: '@ecopages/solid/serve',
			options: {
				extensions: ['.solid.tsx', '.solid.mdx'],
				mdxExtensions: ['.solid.mdx'],
				router: {},
			},
		});
		expect(JSON.parse(JSON.stringify(plugin.serve.options))).toEqual(plugin.serve.options);

		const defaultMdx = solidPlugin({ mdx: {} });
		expect(defaultMdx.extensions).toEqual(['.tsx', '.mdx']);
		expect(defaultMdx.serve.options).toEqual({
			extensions: ['.tsx', '.mdx'],
			mdxExtensions: ['.mdx'],
			router: {},
		});
	});

	it.each([
		['by default', {}, {}],
		['with `true`', { router: true }, {}],
		['with options', { router: { persistLayouts: false } }, { persistLayouts: false }],
		['not with `false`', { router: false }, undefined],
		['not on Pages that are HTML', { hydratePages: false }, undefined],
		['not on Pages that are HTML, with `false`', { hydratePages: false, router: false }, undefined],
	])('runs a client router %s', (_, options, router) => {
		expect(solidPlugin(options).serve.options).not.toHaveProperty('router', false);
		expect((solidPlugin(options).serve.options as { router?: object }).router).toEqual(router);
	});

	it.each([true, {}])('refuses `router: %j` on Pages that are HTML', (router) => {
		expect(() => solidPlugin({ hydratePages: false, router })).toThrow('cannot be combined with `router`');
	});
});

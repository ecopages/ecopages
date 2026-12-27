import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const corePackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
	exports: Record<string, unknown>;
};

describe('@ecopages/core package exports', () => {
	it('publishes the selected role entries and runtime-loaded entries only', () => {
		expect(Object.keys(corePackage.exports).sort()).toEqual(
			[
				'.',
				'./build',
				'./build/contracts',
				'./cli',
				'./client',
				'./config',
				'./config/write-types',
				'./create-app',
				'./declarations',
				'./dev-client',
				'./env',
				'./errors',
				'./global-injector-bootstrap',
				'./hmr/client/hmr-runtime',
				'./html-pages/serve',
				'./integration',
				'./integration/browser-graph',
				'./integration/build',
				'./internal/build',
				'./internal/client',
				'./internal/server',
				'./processor',
				'./processor/contract',
				'./serve',
				'./server-graph',
				'./view-reference',
			].sort(),
		);
	});

	it('no longer exports the APIs the release removed', async () => {
		const integration = await import('./integration.ts');

		expect(integration).not.toHaveProperty('createAppBrowserClientEntry');
		expect(integration.AssetFactory).not.toHaveProperty('createContentScript');
		expect(integration.AssetFactory).not.toHaveProperty('createInlineContentScript');
		expect(integration.AssetFactory).toHaveProperty('createInlineScript');
	});

	it('exports an internal helper from its internal entry only', async () => {
		const entries = [
			[await import('./internal/client.ts'), await import('./client.ts')],
			[await import('./internal/server.ts'), await import('./integration.ts')],
			[await import('./internal/build.ts'), await import('./build.ts')],
			[await import('./internal/build.ts'), await import('./integration/browser-graph.ts')],
			[await import('./internal/build.ts'), await import('./processor.ts')],
		];

		for (const [internal, open] of entries) {
			expect(Object.keys(internal).filter((name) => name in open)).toEqual([]);
		}
	});

	it('publishes no way to run dev outside ecopages dev', () => {
		expect(corePackage.exports).not.toHaveProperty('./dev-server');
	});

	it('no longer exports the module loading of the per-route dev builds', async () => {
		const integration = await import('./integration.ts');
		const build = await import('./build.ts');
		const { HttpError } = await import('./errors/http-error.ts');

		expect(integration).not.toHaveProperty('createSharedServerModuleImporter');
		expect(integration).not.toHaveProperty('createCustomElementServerModuleImporter');
		expect(build).not.toHaveProperty('buildServerModule');
		expect(build).not.toHaveProperty('recordCollectionBuild');
		expect(HttpError).not.toHaveProperty('isHttpError');
		expect(HttpError).not.toHaveProperty('responseFor');
	});

	it('exports the serve helpers from the serve entry only, and the MDX identity helper from the build entry', async () => {
		const root = await import('./index.ts');
		const build = await import('./build.ts');
		const serve = await import('./serve.ts');
		const moved = [
			'contentHash',
			'findIntegrationForFile',
			'isProductionRuntime',
			'loadProductionServerModules',
			'missingProductionServerModuleError',
			'SourceKeys',
			'toSourceKey',
		];

		expect(Object.keys(serve).sort()).toEqual(
			[
				...moved,
				'createAppFromServerGraph',
				'defineServeIntegration',
				'EcopagesApp',
				'loadServeConfigFromServerGraph',
			].sort(),
		);
		for (const name of moved) expect(build).not.toHaveProperty(name);
		expect(root).not.toHaveProperty('attributeMdxComponentIdentity');
		expect(typeof build.attributeMdxComponentIdentity).toBe('function');
	});

	it('keeps the app a server graph creates out of the source-mode entry', async () => {
		const createApp = await import('./adapters/create-app.ts');

		expect(createApp).not.toHaveProperty('createAppFromServerGraph');
		expect(typeof createApp.createApp).toBe('function');
	});

	it('exports isSameBrowserBuild from the client entry for custom navigation runtimes', async () => {
		const client = await import('./client.ts');

		expect(typeof client.isSameBrowserBuild).toBe('function');
	});
});

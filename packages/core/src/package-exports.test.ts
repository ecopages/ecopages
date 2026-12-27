import { globSync, readFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';

const corePackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
	exports: Record<string, unknown>;
};

const sourceRoot = path.dirname(path.fromFileUrl(import.meta.url));

/** An exported declaration whose TSDoc has `@internal`. */
const INTERNAL_DECLARATION =
	/\/\*\*(?:(?!\*\/)[^])*@internal(?:(?!\*\/)[^])*\*\/\s*export (?:async )?(?:const|let|function|class) (\w+)/g;

/** Public on the server from `@ecopages/core/integration`, an entry browser code cannot import. */
const SHARED_WITH_BROWSER_CODE = 'findLostInJson';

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

	it('exports no helper marked internal, or shared through an internal entry, from a public entry', async () => {
		const shared = [
			await import('./internal/build.ts'),
			await import('./internal/client.ts'),
			await import('./internal/server.ts'),
		].flatMap(Object.keys);
		const marked = globSync('**/*.ts', { cwd: sourceRoot }).flatMap((file) =>
			[...readFileSync(path.join(sourceRoot, file), 'utf8').matchAll(INTERNAL_DECLARATION)].map(
				(match) => match[1],
			),
		);
		const open = [
			await import('./index.ts'),
			await import('./build.ts'),
			await import('./client.ts'),
			await import('./dev-client.ts'),
			await import('./integration.ts'),
			await import('./integration/browser-graph.ts'),
			await import('./integration/build.ts'),
			await import('./processor.ts'),
		].flatMap(Object.keys);

		expect(marked).toContain('placeLazyTriggers');
		expect(open.filter((name) => marked.includes(name))).toEqual([]);
		expect(open.filter((name) => shared.includes(name))).toEqual([SHARED_WITH_BROWSER_CODE]);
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

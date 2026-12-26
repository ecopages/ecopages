import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoBuildOnLoadArgs, EcoBuildOnLoadResult, EcoBuildPlugin } from '@ecopages/core/integration/build';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { requireAppRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { createServeIntegration } from '../serve.ts';
import { ReactPlugin, reactPlugin, type ReactServeOptions, type ReactServerComponents } from './react.plugin.ts';

async function createConfig(rootDir: string): Promise<IntegrationRuntimeContext['appConfig']> {
	return await finalizeEcoPagesConfig({ rootDir });
}

/** Compiles one MDX file through the loader plugin, as the bundler would load it. */
async function loadMdx(plugin: EcoBuildPlugin, filePath: string): Promise<string> {
	let load:
		| ((args: EcoBuildOnLoadArgs) => Promise<EcoBuildOnLoadResult | undefined> | EcoBuildOnLoadResult | undefined)
		| undefined;
	await plugin.setup({
		onLoad(_options, callback) {
			load = callback;
		},
		onResolve() {},
		module() {},
		transform() {},
		onEnd() {},
		addWatchFile() {},
		resolve: async () => undefined,
	});
	if (!load) throw new Error('Expected the MDX loader plugin to register an onLoad callback.');
	const result = await load({ path: filePath });
	return String(result?.contents ?? '');
}

async function getMdxLoaderFilter(
	plugin: ReactPlugin,
	appConfig: IntegrationRuntimeContext['appConfig'],
): Promise<RegExp | undefined> {
	let filter: RegExp | undefined;
	await plugin.plugins(appConfig)[0]?.setup({
		onResolve() {},
		onLoad(options) {
			filter = options.filter;
		},
		module() {},
		transform() {},
		onEnd() {},
		addWatchFile() {},
		resolve: async () => undefined,
	});
	return filter;
}

describe('serverComponents', () => {
	function createServerComponents() {
		const plugin: EcoBuildPlugin = { name: 'server-components', setup() {} };
		const requirement = { source: 'src/orders.ts', reason: 'declares cancelOrder' };
		return {
			plugin,
			requirement,
			contract: {
				module: '@acme/server-components/serve',
				serveOptions: (react) => ({ react }),
				createServeIntegration: vi.fn((react, build) => createServeIntegration(react, build)),
				plugins: () => [plugin],
				replaceBrowserModule: async () => undefined,
				vendorPlugins: () => [plugin],
				serverModules: () => ['/app/.eco/functions.js'],
				browserBuilt: vi.fn(async () => {}),
				serverRequirements: () => [requirement],
			} satisfies ReactServerComponents,
		};
	}

	/** The plugin as core has it after `setup`. */
	function createConfigured(
		appConfig: IntegrationRuntimeContext['appConfig'],
		serverComponents?: ReactServerComponents,
	): ReactPlugin {
		return new (class extends ReactPlugin {
			protected override appConfig = appConfig;
		})({ serverComponents });
	}

	it('names its own serve module, with the options of React inside', () => {
		const { contract } = createServerComponents();
		const react = reactPlugin({ renderTimeoutMs: 1000, serverComponents: contract });

		expect(react.serve).toEqual({
			module: '@acme/server-components/serve',
			options: { react: expect.objectContaining({ renderTimeoutMs: 1000 }) },
		});
		expect(contract.createServeIntegration).toHaveBeenCalledOnce();
		expect(reactPlugin({ renderTimeoutMs: 1000 }).serve.module).toBe('@ecopages/react/serve');
	});

	it('creates the serve half as a method, so the object may use `this`', () => {
		const contract = {
			...createServerComponents().contract,
			created: 0,
			createServeIntegration(...args: Parameters<ReactServerComponents['createServeIntegration']>) {
				this.created += 1;
				return createServeIntegration(...args);
			},
		};

		reactPlugin({ serverComponents: contract });

		expect(contract.created).toBe(1);
	});

	it('adds its plugins, server modules and server requirements, and waits for its work on the browser files', async () => {
		const { contract, plugin, requirement } = createServerComponents();
		const appConfig = await createConfig('/tmp/project');
		const react = createConfigured(appConfig, contract);

		expect(react.plugins(appConfig)).toEqual([plugin]);
		expect(react.listProductionServerModuleEntries()).toEqual(['/app/.eco/functions.js']);
		expect(react.listServerRequirements(appConfig)).toEqual([requirement]);
		contract.browserBuilt.mockRejectedValueOnce(new Error('no list written'));
		await expect(react.browserBuilt(['/dist/a.js'])).rejects.toThrow('no list written');
		expect(contract.browserBuilt).toHaveBeenCalledWith(appConfig, ['/dist/a.js']);
	});

	it('adds nothing without the option', async () => {
		const appConfig = await createConfig('/tmp/project');
		const react = createConfigured(appConfig);

		expect(react.plugins(appConfig)).toEqual([]);
		expect(react.listProductionServerModuleEntries()).toEqual([]);
		expect(react.listServerRequirements(appConfig)).toEqual([]);
	});
});

describe('ReactPlugin', () => {
	it('rejects a router adapter that still uses the generated-entry contract', () => {
		const legacy = { name: 'old-router', importPath: '@old/router', components: {}, getRouterProps: () => '' };

		expect(() => reactPlugin({ router: legacy as never })).toThrow(/adapter "old-router" has none/);
	});

	it('accepts a router adapter with a bootstrap', () => {
		expect(() =>
			reactPlugin({ router: { name: 'my-router', bootstrap: '@my/router/page-bootstrap' } }),
		).not.toThrow();
	});

	it.each([true, false, undefined])('rejects the removed explicitGraph: %s', (explicitGraph) => {
		expect(() => reactPlugin({ explicitGraph } as never)).toThrow(
			'`explicitGraph` was renamed to `hydratePages`; remove it if you set a `router`.',
		);
	});

	it('rejects a router with hydratePages: false, and accepts it with true', () => {
		const router = { name: 'my-router', bootstrap: '@my/router/page-bootstrap' };

		expect(() => reactPlugin({ router, hydratePages: false })).toThrow(
			'`hydratePages: false` cannot be combined with a `router`',
		);
		expect(() => reactPlugin({ router, hydratePages: true })).not.toThrow();
	});

	it('supports direct construction with default public options', () => {
		const plugin = reactPlugin();

		expect(plugin.extensions).toEqual(['.tsx']);
		expect(plugin.bundlesPageDependencies).toBe(true);
	});

	it('passes a custom server render timeout to the renderer config', () => {
		const plugin = reactPlugin({ renderTimeoutMs: 2_500 });

		expect((plugin.serve.options as ReactServeOptions).renderTimeoutMs).toBe(2_500);
	});

	it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])(
		'rejects %s as the server render timeout',
		(renderTimeoutMs) => {
			expect(() => reactPlugin({ renderTimeoutMs })).toThrow(
				`reactPlugin({ renderTimeoutMs }) must be a whole number of milliseconds from 1 to 2147483647, got ${renderTimeoutMs}.`,
			);
		},
	);

	it('accepts the longest server render timeout a Node timer allows', () => {
		expect(() => reactPlugin({ renderTimeoutMs: 2_147_483_647 })).not.toThrow();
	});

	it('supports direct construction with MDX public options', () => {
		const plugin = new ReactPlugin({
			extensions: ['.react.tsx'],
			mdx: {
				extensions: ['.docs.mdx'],
			},
		});

		expect(plugin.extensions).toEqual(['.react.tsx', '.docs.mdx']);
		expect((plugin.serve.options as ReactServeOptions).mdxExtensions).toEqual(['.docs.mdx']);
	});

	it('maps the React Page profile to its build plugins once set up for an app runtime', async () => {
		const plugin = new ReactPlugin();
		const profile = { integration: 'react', id: 'react-page', input: { entrypoint: 'src/pages/index.tsx' } };
		expect(() => plugin.bundleProfiles(profile)).toThrow('call setup() first');

		const appConfig = await finalizeEcoPagesConfig({ rootDir: '/tmp/react-profiles', integrations: [plugin] });
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });

		expect(plugin.bundleProfiles(profile).map(({ name }) => name)).toEqual([
			'react-renderer-foreign-jsx-override',
			'ecopages-client-graph-boundary',
			'ecopages-react-foreign-boundary',
		]);
	});

	it('gives each app runtime its own MDX loader at the same root', async () => {
		const plugin = new ReactPlugin({ mdx: {} });
		const firstConfig = await createConfig('/tmp/shared-project');
		const secondConfig = await createConfig('/tmp/shared-project');

		const first = plugin.plugins(firstConfig)[0];
		const second = plugin.plugins(secondConfig)[0];

		expect(first).not.toBe(second);
		expect(plugin.plugins(firstConfig)[0]).not.toBe(first);
	});

	it('gives its MDX loader the app basePath, so a root-relative MDX link lies under it', async () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', undefined);
		const rootDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'ecopages-react-mdx-base-path-'));
		onTestFinished(() => fileSystem.remove(rootDir));
		const filePath = path.join(rootDir, 'src', 'pages', 'index.mdx');
		fileSystem.ensureDir(path.dirname(filePath));
		fileSystem.write(filePath, '[Guide](/guide)\n');
		const appConfig = await finalizeEcoPagesConfig({ rootDir, basePath: '/handbook' });

		const contents = await loadMdx(new ReactPlugin({ mdx: {} }).plugins(appConfig)[0]!, filePath);

		expect(contents).toContain('"/handbook/guide/"');
	});

	it('derives the MDX loader filter from declared MDX extensions only', async () => {
		const plugin = new ReactPlugin({
			extensions: ['.react.tsx'],
			mdx: {
				extensions: ['.react.mdx'],
			},
		});

		const filter = await getMdxLoaderFilter(plugin, await createConfig('/tmp/project'));

		expect(filter?.test('/tmp/project/src/pages/docs.react.mdx')).toBe(true);
		expect(filter?.test('/tmp/project/src/pages/docs.mdx')).toBe(false);
	});

	it('does not merge leftover compilerOptions.mdxExtensions into the loader filter', async () => {
		const plugin = new ReactPlugin({
			extensions: ['.react.tsx'],
			mdx: {
				extensions: ['.react.mdx'],
				compilerOptions: {
					mdxExtensions: ['.mdx'],
				},
			},
		});

		const filter = await getMdxLoaderFilter(plugin, await createConfig('/tmp/project'));

		expect(filter?.test('/tmp/project/src/pages/docs.react.mdx')).toBe(true);
		expect(filter?.test('/tmp/project/src/pages/docs.mdx')).toBe(false);
	});
});

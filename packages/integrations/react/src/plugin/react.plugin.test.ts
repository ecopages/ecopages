import { tmpdir } from 'node:os';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoBuildOnLoadArgs, EcoBuildOnLoadResult, EcoBuildPlugin } from '@ecopages/core/integration/build';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { requireAppRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { getPluginTransform } from '../../../../core/src/__fixtures__/build/transform-plugin.ts';
import { createPartialAppConfig } from '../../../../core/src/__fixtures__/runtime/source-keys-runtime.ts';
import { createEcoComponentMetaPlugin } from '../../../../core/src/plugins/eco-component-meta-plugin.ts';
import { ReactPlugin, reactPlugin, type ReactServeOptions } from './react.plugin.ts';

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
		exposeImport: async () => {},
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
		exposeImport: async () => {},
		resolve: async () => undefined,
	});
	return filter;
}

describe('experimental.serverComponents', () => {
	it('gives a Page the Components of a server component as the copies that render', () => {
		const root = path.fromNative(fileSystem.realpath(fileSystem.mkdtemp(path.join(tmpdir(), 'react-plugin-'))));
		onTestFinished(() => fileSystem.remove(root));
		const write = (file: string, source: string) => {
			fileSystem.write(path.join(root, file), source);
			return source;
		};
		write(
			'row.tsx',
			`import { eco } from '@ecopages/core';\nexport const Row = eco.component({ render: () => null });\n`,
		);
		write(
			'panel.tsx',
			`import { serverComponent } from '@ecopages/react/server';\nimport { Row } from './row';\nexport const Panel = serverComponent({ render: () => <Row /> });\n`,
		);
		const view = write(
			'view.tsx',
			`import { eco } from '@ecopages/core';\nimport { Panel } from './panel';\nexport const View = eco.component({ render: () => <Panel /> });\n`,
		);
		const attribute = (experimental: { serverComponents?: true }) => {
			const config = createPartialAppConfig(root, {
				integrations: [reactPlugin({ experimental })],
			});
			const plugin = createEcoComponentMetaPlugin({ config, environment: 'server' });
			return JSON.stringify(getPluginTransform(plugin).transform(view, path.join(root, 'view.tsx')));
		};

		expect(attribute({ serverComponents: true })).toContain('row.tsx?react-server');
		expect(attribute({})).toContain('row.tsx');
		expect(attribute({})).not.toContain('?react-server');
	});

	it('changes the serve module, and hands it the options of React and of the calls', () => {
		const react = reactPlugin({ renderTimeoutMs: 1000, experimental: { serverComponents: { timeoutMs: 5000 } } });

		expect(react.serve).toEqual({
			module: '@ecopages/react/server/serve',
			options: { react: expect.objectContaining({ renderTimeoutMs: 1000 }), functions: { timeoutMs: 5000 } },
		});
		expect(react.plugins({ integrations: [react] } as never).map(({ name }) => name)).toEqual([
			'ecopages-react-server-environment',
			'ecopages-react-server-identity',
			'ecopages-react-server-browser-stubs',
			'ecopages-react-server-import-guard',
		]);
	});

	it.each([undefined, {}])('adds only the guard of browser code with %j as `experimental`', async (experimental) => {
		const appConfig = await createConfig('/tmp/project');
		const react = new (class extends ReactPlugin {
			protected override appConfig = appConfig;
		})({ experimental });

		expect(react.serve.module).toBe('@ecopages/react/serve');
		expect(react.plugins(appConfig).map(({ name, environments }) => [name, environments])).toEqual([
			['ecopages-react-server-import-guard', ['browser']],
		]);
		expect(react.listProductionServerModuleEntries()).toEqual([]);
		expect(react.listServerRequirements()).toEqual([]);
	});

	it.each<[string, Record<string, unknown>, RegExp]>([
		['a time without end', { timeoutMs: Number.POSITIVE_INFINITY }, /timeoutMs .*milliseconds.*got Infinity/],
		['a time no timer takes', { timeoutMs: 2 ** 31 }, /timeoutMs/],
		['no time', { timeoutMs: 0 }, /timeoutMs/],
		['a size with a unit', { maxBodySize: '100kb' }, /maxBodySize .*bytes.*got '100kb'/],
		['a size that is no number', { maxBodySize: Number.NaN }, /maxBodySize/],
	])('refuses %s', (_name, serverComponents, message) => {
		expect(() => reactPlugin({ experimental: { serverComponents } })).toThrow(message);
	});

	it.each([true, {}, { timeoutMs: 1, maxBodySize: 1024 }] as const)('accepts %j', (serverComponents) => {
		expect(() => reactPlugin({ experimental: { serverComponents } })).not.toThrow();
	});
});

describe('ReactPlugin', () => {
	it.each([true, false, undefined])('rejects the removed explicitGraph: %s', (explicitGraph) => {
		expect(() => reactPlugin({ explicitGraph } as never)).toThrow('`explicitGraph` was removed');
	});

	it.each<[string, Parameters<typeof reactPlugin>[0], { hydratePages: boolean; router?: object }]>([
		['no options', undefined, { hydratePages: true, router: {} }],
		['router: true', { router: true }, { hydratePages: true, router: {} }],
		[
			'router options',
			{ router: { persistLayouts: false } },
			{ hydratePages: true, router: { persistLayouts: false } },
		],
		['router: false', { router: false }, { hydratePages: true, router: undefined }],
		['hydratePages: false', { hydratePages: false }, { hydratePages: false, router: undefined }],
		['both off', { hydratePages: false, router: false }, { hydratePages: false, router: undefined }],
	])('resolves hydration and the client router with %s', (_name, options, { hydratePages, router }) => {
		const serve = reactPlugin(options).serve.options as ReactServeOptions;

		expect({ hydratePages: serve.hydratePages, router: serve.router }).toEqual({ hydratePages, router });
	});

	it.each([true, { viewTransitions: false }])('rejects router %j with hydratePages: false', (router) => {
		expect(() => reactPlugin({ router, hydratePages: false })).toThrow(
			'`hydratePages: false` cannot be combined with `router`',
		);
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

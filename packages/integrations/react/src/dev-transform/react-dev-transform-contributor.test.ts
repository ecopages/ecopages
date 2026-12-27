import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { requireAppRuntime, type DefaultHmrContext, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { RolldownBuildAdapter } from '../../../../core/src/build/rolldown/rolldown-build-adapter.ts';
import { assertBuildSucceeded } from '../../../../core/src/build/build-log.ts';
import { DevModuleAccess } from '../../../../core/src/dev/transform-server/dev-module-access.ts';
import { ReactDevTransformContributor } from './react-dev-transform-contributor.ts';
import { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import { ReactHmrStrategy } from '../hmr/hmr-strategy.ts';
import { ReactPlugin } from '../plugin/react.plugin.ts';
import type { ReactRouterAdapter } from '../contracts/router-adapter.ts';

function createStrategy(routerAdapter?: ReactRouterAdapter, srcDir = '/tmp/src'): ReactHmrStrategy {
	return new ReactHmrStrategy({
		routerAdapter,
		integrationOf: () => undefined,
		context: {
			getWatchedFiles: () => new Map(),
			getRegisteredEntrypoints: () => new Map(),
			getModuleUrl: () => '/assets/__eco_dev__/module.js',
			getSrcDir: () => srcDir,
			isPageFile: () => false,
			isLayoutFile: () => false,
			getEntrypointDependencyGraph: () => ({
				supportsSelectiveInvalidation: () => true,
				getDependencyEntrypoints: () => new Set(),
				setEntrypointDependencies: () => {},
				clearEntrypointDependencies: () => {},
				reset: () => {},
			}),
			importServerModule: async () => ({}),
		} as DefaultHmrContext,
		pageMetadataCache: new HmrPageMetadataCache(),
	});
}

/** The contributor that a React plugin without options registers for the app of `appSrc`. */
async function registeredContributor(appSrc: string): Promise<ReactDevTransformContributor> {
	const plugin = new ReactPlugin();
	const appConfig = await finalizeEcoPagesConfig({ rootDir: path.dirname(appSrc), integrations: [plugin] });
	let registered: ReactDevTransformContributor | undefined;
	const hmr = {
		getDefaultContext: () => ({ getSrcDir: () => appSrc }),
		registerStrategy: () => {},
		registerDevTransformContributor: (contributor: ReactDevTransformContributor) => (registered = contributor),
	};
	const runtime = { ...requireAppRuntime(appConfig), build: { hmr } };
	plugin.hmr({ appConfig, runtime } as unknown as IntegrationRuntimeContext);
	if (!registered) throw new Error('The React plugin registered no contributor.');
	return registered;
}

/**
 * A workspace package beside an app, the dev access policy of that app, and a build of one package module with the
 * contributor's vendor bundle plugins, as the dev server builds a linked package imported by a bare specifier.
 */
async function withVendorWorkspace(
	run: (workspace: {
		root: string;
		writeModule: (name: string, source: string) => string;
		buildVendor: (entry: string) => Promise<string>;
	}) => Promise<void>,
	createContributor = async (appSrc: string): Promise<ReactDevTransformContributor> =>
		new ReactDevTransformContributor({ strategy: createStrategy(undefined, appSrc) }),
): Promise<void> {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-react-vendor-'))));
	const appSrc = path.join(root, 'app/src');
	const packageRoot = path.join(root, 'packages/lib');
	mkdirSync(appSrc, { recursive: true });
	mkdirSync(path.join(packageRoot, 'src'), { recursive: true });
	const access = new DevModuleAccess({ srcDir: appSrc, workspaceRoot: root, workspacePackageRoots: [packageRoot] });
	try {
		const contributor = await createContributor(appSrc);
		await run({
			root,
			writeModule: (name, source) => {
				const file = path.join(packageRoot, 'src', name);
				writeFileSync(file, source, 'utf-8');
				return file;
			},
			buildVendor: async (entry) => {
				const result = await new RolldownBuildAdapter().build({
					environment: 'browser',
					entrypoints: [entry],
					outdir: path.join(root, 'dist'),
					root,
					target: 'browser',
					format: 'esm',
					plugins: [...(await contributor.getVendorBundlePlugins(access))],
				});
				assertBuildSucceeded(result, 'Vendor build failed');
				return result.outputs.map((output) => readFileSync(output.path, 'utf8')).join('\n');
			},
		});
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

describe('ReactDevTransformContributor', () => {
	it('adds the plugins of server components to the build of a linked package', async () => {
		const plugin = { name: 'server-components', setup() {} };
		const strategy = createStrategy();
		const access = new DevModuleAccess({ srcDir: '/tmp/src', workspaceRoot: '/tmp', workspacePackageRoots: [] });
		const own = await new ReactDevTransformContributor({ strategy }).getVendorBundlePlugins(access);

		const contributor = new ReactDevTransformContributor({ strategy, vendorPlugins: () => [plugin] });

		expect((await contributor.getVendorBundlePlugins(access)).map(({ name }) => name)).toEqual([
			...own.map(({ name }) => name),
			'server-components',
		]);
	});

	it('refuses the server package in a linked package while server components are off', async () => {
		await withVendorWorkspace(async ({ writeModule, buildVendor }) => {
			const save = writeModule(
				'save.ts',
				"import { serverFunction } from '@ecopages/react/server';\nexport const save = serverFunction({ handler: () => 'SERVER_CODE' });\n",
			);

			await expect(buildVendor(save)).rejects.toThrow(
				/save\.ts brings '@ecopages\/react\/server' into browser code while server components are off/u,
			);
		}, registeredContributor);
	});

	it('fails a vendor bundle whose module inlines a file the dev server may not read, without opening it', async () => {
		await withVendorWorkspace(async ({ root, writeModule, buildVendor }) => {
			const envFile = path.join(root, '.env');
			writeFileSync(envFile, 'SECRET=vendor-leak\n', 'utf-8');
			const secret = writeModule(
				'secret.ts',
				"export const secret = fs.readFileSync(path.resolve('../.env'), 'utf8');\n",
			);
			const opened: string[] = [];
			for (const method of ['hash', 'readFileSync', 'readFile', 'readFileAsBuffer'] as const) {
				const original = fileSystem[method].bind(fileSystem) as (file: string) => unknown;
				vi.spyOn(fileSystem, method).mockImplementation(((file: string) => {
					if (file.endsWith('/.env')) opened.push(file);
					return original(file);
				}) as never);
			}

			try {
				await expect(buildVendor(secret)).rejects.toThrow(/reads \S*\.env\n/u);
				expect(opened).toEqual([]);
			} finally {
				vi.restoreAllMocks();
			}
		});
	});

	it('inlines in a vendor bundle a file the dev server may read', async () => {
		await withVendorWorkspace(async ({ root, writeModule, buildVendor }) => {
			writeFileSync(path.join(root, 'packages/lib/greeting.txt'), 'hello from lib', 'utf-8');
			const greeting = writeModule(
				'greeting.ts',
				"export const greeting = fs.readFileSync(path.resolve('../packages/lib/greeting.txt'), 'utf8');\n",
			);

			expect(await buildVendor(greeting)).toContain('"hello from lib"');
		});
	});

	it('supplies the client-graph boundary as a vendor bundle plugin', async () => {
		const contributor = new ReactDevTransformContributor({ strategy: createStrategy() });

		const vendorPlugins = await contributor.getVendorBundlePlugins(
			new DevModuleAccess({ srcDir: '/tmp/src', workspaceRoot: '/tmp' }),
		);
		expect(vendorPlugins.length).toBeGreaterThan(0);
		expect(vendorPlugins.some((plugin) => plugin.name?.includes('client-graph'))).toBe(true);
	});

	it('declares the packages the static bootstraps and Page modules import, resolved from this package', () => {
		const contributor = new ReactDevTransformContributor({ strategy: createStrategy() });

		const { resolveFrom, specifiers } = contributor.getVendorEntries();

		expect(specifiers).toEqual(
			expect.arrayContaining([
				'react',
				'react/jsx-runtime',
				'react-dom/client',
				'@ecopages/react/page-bootstrap',
				'@ecopages/react/page-runtime',
				'@ecopages/react/island-bootstrap',
				'@ecopages/react/late-island-bootstrap',
				'@ecopages/react/island-hmr-setup',
			]),
		);
		expect(resolveFrom).toContain(path.join('packages', 'integrations', 'react'));
	});

	it('declares the bootstrap of a router adapter, which no scanned module imports', () => {
		const router: ReactRouterAdapter = { name: 'test-router', bootstrap: '@test/router/page-bootstrap' };

		const withRouter = new ReactDevTransformContributor({ strategy: createStrategy(router) }).getVendorEntries();
		const withoutRouter = new ReactDevTransformContributor({ strategy: createStrategy() }).getVendorEntries();

		expect(withRouter.specifiers).toContain('@test/router/page-bootstrap');
		expect(withoutRouter.specifiers).not.toContain('@test/router/page-bootstrap');
	});
});

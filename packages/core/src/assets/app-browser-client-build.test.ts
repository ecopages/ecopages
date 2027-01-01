import { getDeclaredDependencyKey } from './asset-processing-service/asset-dependency-keys.ts';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { beforeEach, afterEach, test, vi } from 'vitest';
import type { EcoBuildPlugin } from '../build/contracts/build-types.ts';
import type { BuildSuccess } from '../build/build-adapter.ts';
import type { GroupedGraphBuildPlan } from '../route-renderer/orchestration/page-browser-graph/grouped-graph-build-plan.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { AssetDefinition, BundleProfile, ScriptAsset } from './asset-processing-service/assets.types.ts';
import { ProcessedAssetLedger } from './asset-processing-service/processed-asset-ledger.ts';
import { prepareAssetDependencies } from './asset-processing-service/asset-resolver.ts';
import { contentHash } from '../utils/content-hash.ts';

const { bundleGroupedEntries, setPrebuiltUrls, htmlScriptPath } = vi.hoisted(() => ({
	bundleGroupedEntries: vi.fn(),
	setPrebuiltUrls: vi.fn(),
	htmlScriptPath: { value: '' },
}));

vi.mock('./browser-bundle.service.ts', () => ({
	BrowserBundleService: class {
		bundleGroupedEntries = bundleGroupedEntries;
	},
}));

vi.mock('../html-pages/html-page-module-scripts.ts', () => ({
	collectHtmlPageModuleScriptBuildInputs: () => ({
		htmlFiles: [],
		scripts: [htmlScriptPath.value],
		files: [htmlScriptPath.value],
		fingerprint: 'html-scripts',
	}),
	setPrebuiltHtmlPageModuleScriptUrls: setPrebuiltUrls,
}));

import { buildAppBrowserClient } from './app-browser-client-build.ts';
import { createPartialAppConfig, createSourceKeysRuntime } from '../__fixtures__/runtime/source-keys-runtime.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';

function required<T>(value: T | undefined): T {
	assert.ok(value);
	return value;
}

function createIslandEntry(
	rootDir: string,
	islandName: string,
): { integrationName: string; dependency: Extract<AssetDefinition, { kind: 'script' }> } {
	const islandFile = path.join(rootDir, 'src', `${islandName}.tsx`);
	return {
		integrationName: 'react',
		dependency: {
			kind: 'script' as const,
			source: 'file' as const,
			filepath: islandFile,
			bundle: true,
			position: 'head' as const,
			attributes: { type: 'module', 'data-eco-script-id': islandName },
		},
	};
}

function createLazyEntry(): GroupedGraphBuildPlan['pageClientEntries'][number] {
	return {
		integrationName: 'ecopages-jsx',
		dependency: {
			kind: 'script',
			source: 'file',
			filepath: path.join(rootDir, 'src', 'lazy.script.ts'),
			bundle: true,
			position: 'head',
			attributes: { type: 'module', 'data-eco-lazy-key': 'lazy-route-a' },
		},
	};
}

function createGroupedIntegration(name: string, bundleId: string) {
	return {
		name,
		prepareAssetDependencies(dependencies: AssetDefinition[]) {
			for (const dependency of dependencies) {
				if (dependency.kind !== 'script') continue;
				dependency.groupedBundle = { id: bundleId, entryName: `${name}-route-script` };
			}
			return dependencies;
		},
		browserBuilt: () => undefined,
	};
}

function createTestAppConfig(rootDir: string): EcoPagesAppConfig {
	return createPartialAppConfig(
		rootDir,
		{
			integrations: [
				createGroupedIntegration('ecopages-jsx', 'jsx-page'),
				createGroupedIntegration('lit', 'lit-page'),
			],
			absolutePaths: {
				rootDir,
				srcDir: path.join(rootDir, 'src'),
				pagesDir: path.join(rootDir, 'pages'),
				distDir: path.join(rootDir, 'dist', 'client'),
				workDir: path.join(rootDir, '.eco'),
			},
		},
		{ undeliverableStylesheets: new Map() },
	);
}

type PlannedRoute = {
	script?: AssetDefinition;
	pageClientEntries?: GroupedGraphBuildPlan['pageClientEntries'];
};

/** One Integration's plan, with each route script prepared as planning prepares it. */
function createPlan(
	appConfig: EcoPagesAppConfig,
	integrationName: string,
	routes: PlannedRoute[],
	bundledScripts: AssetDefinition[] = [],
): GroupedGraphBuildPlan {
	return {
		integrationName,
		bundledScripts: [
			...routes.flatMap(({ script }) =>
				script ? [preparedRouteScript(appConfig, script, integrationName)] : [],
			),
			...bundledScripts,
		],
		pageClientEntries: routes.flatMap((route, index) =>
			route.pageClientEntries ? [...route.pageClientEntries] : [createIslandEntry(rootDir, `island-${index}`)],
		),
		deliveredStylesheets: [],
	};
}

function ledgerOf(appConfig: EcoPagesAppConfig): ProcessedAssetLedger {
	return required(appConfig.appRuntime).processedAssets;
}

/** The route script as asset processing prepares it for `integrationName`, which is how rendering looks it up. */
function preparedRouteScript(
	appConfig: EcoPagesAppConfig,
	routeScript: AssetDefinition,
	integrationName: string,
): AssetDefinition {
	const integration = appConfig.integrations.find((entry) => entry.name === integrationName);
	return required(
		prepareAssetDependencies([{ ...routeScript }], integration, requireAppRuntime(appConfig).sourceKeys)[0],
	);
}

function assertHtmlModuleScriptUrls(): void {
	const buildCall = required(setPrebuiltUrls.mock.calls[0]);
	const urls = buildCall[2] as Map<string, string> | undefined;
	const htmlUrl = required(urls?.get('src/shell.ts'));
	assert.equal(htmlUrl, `/assets/html-${contentHash('src/shell.ts', 16)}-hash.js`);
}

let rootDir = '';
let htmlScript = '';
let originalGzipFile: typeof fileSystem.gzipFile;

beforeEach(() => {
	rootDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'eco-app-browser-build-')));
	htmlScript = path.join(rootDir, 'src', 'shell.ts');
	mkdirSync(path.dirname(htmlScript), { recursive: true });
	writeFileSync(htmlScript, 'export const shell = true;');
	const htmlPackageEntry = path.join(rootDir, 'node_modules', 'html-only-package', 'index.js');
	mkdirSync(path.dirname(htmlPackageEntry), { recursive: true });
	writeFileSync(htmlPackageEntry, 'export const htmlPackage = true;');
	htmlScriptPath.value = htmlScript;
	originalGzipFile = fileSystem.gzipFile;
	fileSystem.gzipFile = vi.fn(() => {});
	bundleGroupedEntries.mockReset();
	setPrebuiltUrls.mockReset();
	bundleGroupedEntries.mockImplementation(
		async (entries: Array<{ entryName: string; entrypoint: string }>, options: { outdir: string }) => {
			const outputs = entries.map(({ entryName }) => ({
				path: path.join(options.outdir, `${entryName}-hash.js`),
			}));
			return {
				success: true,
				outputs: [...outputs, { path: path.join(options.outdir, 'shared-chunk.js') }],
				warnings: [],
				dependencyGraph: {
					entrypoints: Object.fromEntries(
						entries.map(({ entrypoint }) => [
							entrypoint,
							entrypoint === htmlScript ? [entrypoint, htmlPackageEntry] : [entrypoint],
						]),
					),
				},
				entryOutputs: Object.fromEntries(
					entries.map(({ entryName }, index) => [entryName, outputs[index]?.path]),
				),
				outputGraph: {},
			} satisfies BuildSuccess;
		},
	);
});

afterEach(() => {
	fileSystem.gzipFile = originalGzipFile;
	rmSync(rootDir, { recursive: true, force: true });
});

test('buildAppBrowserClient builds a script two Integrations declare once and records it under each declaring key', async () => {
	const routeScript = {
		kind: 'script' as const,
		source: 'file' as const,
		filepath: path.join(rootDir, 'src', 'shared-store.ts'),
		bundle: true,
		position: 'head' as const,
	};
	const appConfig = createTestAppConfig(rootDir);
	const islandA = createIslandEntry(rootDir, 'island-a');
	const lazyEntry = createLazyEntry();
	const plans = [
		createPlan(appConfig, 'ecopages-jsx', [
			{ script: routeScript, pageClientEntries: [islandA, lazyEntry] },
			{ script: routeScript },
		]),
		createPlan(appConfig, 'lit', [{ script: routeScript, pageClientEntries: [] }]),
	];

	await buildAppBrowserClient(appConfig, plans, []);

	assert.equal(bundleGroupedEntries.mock.calls.length, 1);
	assert.equal(required(bundleGroupedEntries.mock.calls[0])[0].length, 5);
	const ledger = ledgerOf(appConfig);
	const jsxRouteAsset = required(ledger.lookup(preparedRouteScript(appConfig, routeScript, 'ecopages-jsx')));
	const litRouteAsset = required(ledger.lookup(preparedRouteScript(appConfig, routeScript, 'lit')));
	assert.match(jsxRouteAsset.srcUrl ?? '', /^\/assets\/client-[a-f0-9]+-hash\.js$/);
	assert.equal(jsxRouteAsset.srcUrl, litRouteAsset.srcUrl);
	assert.match(required(ledger.lookup(islandA.dependency)).srcUrl ?? '', /^\/assets\/client-[a-f0-9]+-hash\.js$/);
	assert.equal(required(ledger.lookup(lazyEntry.dependency)).attributes?.['data-eco-lazy-key'], 'lazy-route-a');
	assert.equal(ledger.hasBrowserBuild, true);
	assert.ok(ledger.serialize().browserOutputs?.includes('client/assets/shared-chunk.js'));
	assertHtmlModuleScriptUrls();
});

test('buildAppBrowserClient builds a file once, whatever its declarations differ in and also when an HTML Page links it', async () => {
	const declare = (filepath: string, excludeFromHtml: boolean) => ({
		integrationName: 'react',
		dependency: { ...createIslandEntry(rootDir, 'counter').dependency, filepath, excludeFromHtml },
	});
	const counter = path.join(rootDir, 'src', 'counter.tsx');
	const declarations = [declare(counter, true), declare(counter, false)];
	const linked = declare(htmlScript, true);
	const appConfig = createTestAppConfig(rootDir);
	const plan = createPlan(appConfig, 'react', [{ pageClientEntries: [...declarations, linked] }]);

	await buildAppBrowserClient(appConfig, [plan], []);

	const [entries] = required(bundleGroupedEntries.mock.calls[0]);
	assert.deepEqual(
		entries.map(({ entrypoint }: { entrypoint: string }) => entrypoint),
		[counter, htmlScript],
	);
	const ledger = ledgerOf(appConfig);
	const [first, second] = declarations.map(({ dependency }) => required(ledger.lookup(dependency)));
	assert.ok(first?.srcUrl);
	assert.equal(first.srcUrl, second?.srcUrl);
	assert.deepEqual([first.excludeFromHtml, second?.excludeFromHtml], [true, false]);
	const htmlUrls = required(setPrebuiltUrls.mock.calls[0])[2] as Map<string, string>;
	assert.equal(htmlUrls.get('src/shell.ts'), required(ledger.lookup(linked.dependency)).srcUrl);
});

for (const form of ['node-module', 'file'] as const) {
	test(`buildAppBrowserClient fails when two Integrations declare one package version from two installed folders, as a ${form} script`, async () => {
		const installs = [path.join(rootDir, 'node_modules'), path.join(rootDir, 'other', 'node_modules')].map(
			(modules) => {
				const packageDir = path.join(modules, 'dup-lib');
				mkdirSync(path.join(packageDir, 'dist'), { recursive: true });
				writeFileSync(
					path.join(packageDir, 'package.json'),
					JSON.stringify({ name: 'dup-lib', version: '1.0.0' }),
				);
				const entry = path.join(packageDir, 'dist', 'widget.js');
				writeFileSync(entry, 'export const widget = true;');
				const declared = { kind: 'script' as const, bundle: true, position: 'head' as const };
				return form === 'node-module'
					? {
							...declared,
							source: 'node-module' as const,
							importPath: path.fromNative(fileSystem.realpath(entry)),
						}
					: { ...declared, source: 'file' as const, filepath: path.fromNative(fileSystem.realpath(entry)) };
			},
		);
		const appConfig = createTestAppConfig(rootDir);
		const plans = [
			createPlan(appConfig, 'ecopages-jsx', [], [required(installs[0])]),
			createPlan(appConfig, 'lit', [], [required(installs[1])]),
		];

		await assert.rejects(
			() => buildAppBrowserClient(appConfig, plans, []),
			/Two installed copies of "dup-lib@1\.0\.0" were found at .*node_modules.*other.*node_modules/su,
		);
		assert.equal(bundleGroupedEntries.mock.calls.length, 0);
	});
}

test('buildAppBrowserClient tells each Integration once which browser files were written', async () => {
	const appConfig = createTestAppConfig(rootDir);
	const browserBuilt = vi.spyOn(required(appConfig.integrations[0]), 'browserBuilt');

	await buildAppBrowserClient(appConfig, [createPlan(appConfig, 'ecopages-jsx', [{}])], []);

	assert.equal(browserBuilt.mock.calls.length, 1);
	const outputs = required(browserBuilt.mock.calls[0])[0].map((file) => path.basename(file));
	assert.ok(outputs.includes('shared-chunk.js'));
	assert.ok(outputs.length > 1);
});

test('buildAppBrowserClient fails when an Integration cannot finish what it does with the browser files', async () => {
	const appConfig = createTestAppConfig(rootDir);
	vi.spyOn(required(appConfig.integrations[0]), 'browserBuilt').mockImplementation(async () => {
		await Promise.resolve();
		throw new Error('no list written');
	});

	await assert.rejects(
		buildAppBrowserClient(appConfig, [createPlan(appConfig, 'ecopages-jsx', [{}])], []),
		/no list written/,
	);
});

test('buildAppBrowserClient passes the stylesheets every planned Page delivers to the build', async () => {
	const appConfig = createTestAppConfig(rootDir);
	const card = path.join(rootDir, 'src', 'card.module.css');
	const button = path.join(rootDir, 'src', 'button.module.css');
	const plans = [
		{ ...createPlan(appConfig, 'ecopages-jsx', [{}]), deliveredStylesheets: [card] },
		{ ...createPlan(appConfig, 'lit', [{}]), deliveredStylesheets: [button, card] },
	];

	await buildAppBrowserClient(appConfig, plans, []);

	const [, options] = required(bundleGroupedEntries.mock.calls[0]);
	assert.deepEqual([...(options.deliveredStylesheets ?? [])].sort(), [button, card].sort());
});

test('buildAppBrowserClient fails on CSS the server graph imports that no planned Page lists', async () => {
	const appConfig = createTestAppConfig(rootDir);
	const listed = path.join(rootDir, 'src', 'listed.css');
	const lost = path.join(rootDir, 'src', 'lost.css');
	const { undeliverableStylesheets } = requireAppRuntime(appConfig);
	const record = (stylesheet: string) =>
		undeliverableStylesheets.set(stylesheet, {
			error: new Error(`lost ${path.basename(stylesheet)}`),
			stylesheet: { importer: path.join(rootDir, 'kit.js'), stylesheet, reachesPage: () => false },
		});
	const plans = [{ ...createPlan(appConfig, 'lit', [{}]), deliveredStylesheets: [listed] }];

	record(listed);
	await buildAppBrowserClient(appConfig, plans, []);
	record(lost);

	await assert.rejects(buildAppBrowserClient(appConfig, plans, []), /lost lost\.css/u);
});

test('buildAppBrowserClient passes each script the stylesheets that every plan bundling it delivers', async () => {
	const appConfig = createTestAppConfig(rootDir);
	const card = path.join(rootDir, 'src', 'card.module.css');
	const first = createPlan(appConfig, 'ecopages-jsx', [
		{
			script: {
				kind: 'script',
				source: 'file',
				filepath: path.join(rootDir, 'src', 'shared-store.ts'),
				bundle: true,
				position: 'head',
			},
		},
	]);
	const script = required(first.bundledScripts[0]);
	const key = getDeclaredDependencyKey(script, requireAppRuntime(appConfig).sourceKeys);
	const plans = [
		{ ...first, deliveredStylesheets: [card], deliveredStylesheetsByScript: new Map([[key, [card]]]) },
		{ ...first, deliveredStylesheets: [], deliveredStylesheetsByScript: new Map([[key, []]]) },
	];

	await buildAppBrowserClient(appConfig, plans, []);

	const [entries, options] = required(bundleGroupedEntries.mock.calls[0]);
	assert.deepEqual(options.deliveredStylesheetsByEntry, { [required(entries[0]).entrypoint]: [] });
});

test('buildAppBrowserClient records a shared script once however many routes declare it', async () => {
	const routeScript: Extract<AssetDefinition, { kind: 'script' }> = {
		kind: 'script',
		source: 'file',
		filepath: path.join(rootDir, 'src', 'shared-store.ts'),
		bundle: true,
		position: 'head',
	};
	const recordFor = async (routeCount: number) => {
		bundleGroupedEntries.mockClear();
		const appConfig = createTestAppConfig(rootDir);
		await buildAppBrowserClient(
			appConfig,
			[
				createPlan(
					appConfig,
					'ecopages-jsx',
					Array.from({ length: routeCount }, () => ({
						script: routeScript,
						pageClientEntries: [createIslandEntry(rootDir, 'shared-island')],
					})),
					Array.from({ length: routeCount }, () => ({
						kind: 'script' as const,
						source: 'file' as const,
						filepath: path.join(rootDir, 'src', 'counter.script.ts'),
					})),
				),
			],
			[],
		);
		return ledgerOf(appConfig).serialize();
	};

	const twoRoutes = await recordFor(2);
	const sixRoutes = await recordFor(6);

	assert.equal(twoRoutes.entries.length, 3);
	assert.deepEqual(sixRoutes, twoRoutes);
});

test('buildAppBrowserClient records outputs that a build moved to another folder restores', async () => {
	const componentScript = (appRoot: string): Extract<AssetDefinition, { source: 'file' }> => ({
		kind: 'script',
		source: 'file',
		filepath: path.join(appRoot, 'src', 'components', 'counter.script.ts'),
		position: 'head',
	});
	const appConfig = createTestAppConfig(rootDir);
	await buildAppBrowserClient(
		appConfig,
		[
			{
				integrationName: 'lit',
				bundledScripts: [componentScript(rootDir)],
				pageClientEntries: [],
				deliveredStylesheets: [],
			},
		],
		[],
	);
	const built = required(ledgerOf(appConfig).lookup(componentScript(rootDir)));

	const movedRoot = path.join(rootDir, 'moved');
	const moved = createSourceKeysRuntime(movedRoot).processedAssets;
	moved.restore(JSON.parse(JSON.stringify(ledgerOf(appConfig).serialize())));
	const restored = required(moved.lookup(componentScript(movedRoot)));

	assert.equal(restored.srcUrl, built.srcUrl);
	assert.equal(restored.filepath, path.join(movedRoot, path.relative(rootDir, required(built.filepath))));
	assert.equal(restored.sourceKey, path.relative(movedRoot, required(componentScript(movedRoot).filepath)));
	assert.doesNotMatch(JSON.stringify(ledgerOf(appConfig).serialize()), /\\/);
	assert.ok(!JSON.stringify(ledgerOf(appConfig).serialize()).includes(rootDir));
});

test('buildAppBrowserClient exposes imports and records the public URL of each and of what it imports', async () => {
	const appConfig = createTestAppConfig(rootDir);
	const importer = path.join(rootDir, 'src', 'page.tsx');
	const withoutImports = required(bundleGroupedEntries.getMockImplementation());
	bundleGroupedEntries.mockImplementation(async (entries, options) => {
		const result = await withoutImports(entries, options);
		const output = path.join(options.outdir, 'panel.js');
		const shared = path.join(options.outdir, 'shared-chunk.js');
		return {
			...result,
			outputs: [...result.outputs, { path: output }],
			outputGraph: { [output]: { imports: [shared], dynamicImports: [] } },
			exposedImports: [{ importer, specifier: './panel.tsx', output }],
		};
	});

	await buildAppBrowserClient(appConfig, [createPlan(appConfig, 'lit', [{ script: undefined }])], []);

	assert.equal(required(bundleGroupedEntries.mock.calls[0])[1].exposedImports, true);
	assert.deepEqual(ledgerOf(appConfig).lookupBrowserImport('src/page.tsx?import=./panel.tsx'), {
		url: '/assets/panel.js',
		imports: ['/assets/shared-chunk.js'],
	});
});

test('identifies the app-wide browser build by all of its output names, independent of order', async () => {
	const files = ['entry-hash.js', 'shared-a.js', 'shared-a.css', 'image-a.png'];
	const build = async (names: string[]) => {
		const appConfig = createTestAppConfig(rootDir);
		bundleGroupedEntries.mockImplementationOnce(async (entries, { outdir }) => {
			const outputs = names.map((name) => ({ path: path.join(outdir, name) }));
			return {
				success: true,
				outputs,
				warnings: [],
				dependencyGraph: { entrypoints: {} },
				entryOutputs: { [entries[0].entryName]: path.join(outdir, files[0]!) },
				outputGraph: {},
			} satisfies BuildSuccess;
		});
		await buildAppBrowserClient(appConfig, [], []);
		return ledgerOf(appConfig).serialize().browserBuildId;
	};

	const identity = await build(files);
	assert.equal(
		identity,
		contentHash(
			files
				.map((file) => `client/assets/${file}`)
				.sort()
				.join('\0'),
		),
	);
	assert.equal(await build([...files].reverse()), identity);
	for (const file of files) {
		assert.notEqual(await build(files.map((name) => (name === file ? `next-${name}` : name))), identity);
	}
});

test.each<[string, NonNullable<ScriptAsset['bundleOptions']>]>([
	['minify', { minify: false }],
	['treeshaking', { treeshaking: false }],
	['define', { define: { APP_MODE: '"special"' } }],
	['excludeAppBuildPlugins', { excludeAppBuildPlugins: ['special-plugin'] }],
])('buildAppBrowserClient rejects a script that overrides %s', async (option, bundleOptions) => {
	const appConfig = createTestAppConfig(rootDir);
	const entry = createIslandEntry(rootDir, 'special-island');
	entry.dependency.bundleOptions = bundleOptions;
	const plan = createPlan(appConfig, 'ecopages-jsx', [{ pageClientEntries: [entry] }]);

	await assert.rejects(
		() => buildAppBrowserClient(appConfig, [plan], []),
		(error: Error) => {
			assert.match(error.message, /special-island\.tsx/u);
			assert.ok(error.message.includes(option));
			assert.match(error.message, /Integration.*react/u);
			return true;
		},
	);
	assert.equal(bundleGroupedEntries.mock.calls.length, 0);
});

test('buildAppBrowserClient builds entries with different bundle profiles together and passes each plugin once', async () => {
	const firstBoundary: EcoBuildPlugin = { name: 'ecopages-client-graph-boundary', setup() {} };
	const secondBoundary: EcoBuildPlugin = { name: 'ecopages-client-graph-boundary', setup() {} };
	const sharedPlugin: EcoBuildPlugin = { name: 'shared-plugin', setup() {} };
	const bundleProfiles = vi.fn((profile: BundleProfile) =>
		profile.input === 'first' ? [firstBoundary, sharedPlugin] : [sharedPlugin, secondBoundary],
	);
	const profile = (input: string): BundleProfile => ({ integration: 'react', id: 'react-island', input });
	const firstIsland = createIslandEntry(rootDir, 'island-first');
	const secondIsland = createIslandEntry(rootDir, 'island-second');
	firstIsland.dependency.bundleOptions = { profile: profile('first'), external: ['first-runtime'] };
	secondIsland.dependency.bundleOptions = {
		profile: profile('second'),
		external: ['second-runtime'],
		minify: true,
		treeshaking: true,
		define: {},
		excludeAppBuildPlugins: [],
	};
	const appConfig = createTestAppConfig(rootDir);
	appConfig.integrations.push({
		name: 'react',
		bundleProfiles,
		browserBuilt: () => undefined,
	} as unknown as EcoPagesAppConfig['integrations'][number]);
	const plan = createPlan(appConfig, 'react', [
		{
			script: {
				kind: 'script',
				source: 'file',
				filepath: path.join(rootDir, 'src', 'plain-route.ts'),
				bundle: true,
				position: 'head',
			},
			pageClientEntries: [firstIsland],
		},
		{ pageClientEntries: [secondIsland] },
	]);

	await buildAppBrowserClient(appConfig, [plan], []);

	assert.equal(bundleGroupedEntries.mock.calls.length, 1);
	const [entries, options] = required(bundleGroupedEntries.mock.calls[0]);
	assert.ok(entries.length > 2);
	assert.deepEqual(options.plugins, [firstBoundary, sharedPlugin, secondBoundary]);
	assert.deepEqual(bundleProfiles.mock.calls, [[profile('first')], [profile('second')]]);
	assert.deepEqual(options.external, ['first-runtime', 'second-runtime']);
	assert.equal(options.minify, true);
	assert.equal(options.splitting, true);
});

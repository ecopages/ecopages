import assert from 'node:assert/strict';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { getServerBundleOutputPaths } from '../build/server-bundle-deploy-manifest.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { useEmptyServerModules } from '../__fixtures__/runtime/empty-server-modules.ts';
import type { GroupedGraphBuildPlan } from '../route-renderer/orchestration/page-browser-graph/grouped-graph-build-plan.ts';
import type { PlannedRouteInstance } from '../route-renderer/orchestration/integration-renderer.ts';
import type { AssetDefinition, ProcessedAsset } from '../assets/asset-processing-service/assets.types.ts';
import { AssetFactory } from '../assets/asset-processing-service/asset.factory.ts';
import { APP_BROWSER_CLIENT_BUNDLE_ID } from '../assets/asset-processing-service/app-browser-client-bundle.ts';
import {
	PRODUCTION_ASSET_LEDGER_FILENAME,
	writeProductionAssetLedger,
	type ProductionAssetLedgerFile,
} from '../build/production-asset-ledger.ts';
import {
	getPrebuiltHtmlPageModuleScriptUrls,
	restorePrebuiltHtmlPageModuleScriptUrls,
} from '../html-pages/html-page-module-script-state.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { resolveIntegrationDependencies } from '../build/app-build-manifest-runtime.ts';
import {
	clearProductionPageBrowserGraphSession,
	prebuildProductionPageBrowserGraphs,
	shouldPrebuildProductionPageBrowserGraphs,
} from './production-page-browser-graph-prebuild.ts';
import { restoreProductionBrowserBuild } from '../adapters/shared/runtime/restore-production-browser-build.ts';

const { buildAppBrowserClientMock } = vi.hoisted(() => ({ buildAppBrowserClientMock: vi.fn() }));

vi.mock('../assets/app-browser-client-build.ts', () => ({
	buildAppBrowserClient: buildAppBrowserClientMock,
}));

beforeEach(() => {
	vi.stubEnv('NODE_ENV', 'production');
	buildAppBrowserClientMock.mockReset();
});

const temporaryRoots: string[] = [];

afterEach(() => {
	for (const rootDir of temporaryRoots.splice(0)) rmSync(rootDir, { recursive: true, force: true });
});

async function createAppConfig(rootDir?: string): Promise<EcoPagesAppConfig> {
	const appRoot = rootDir ?? path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'eco-production-prebuild-')));
	if (!rootDir) temporaryRoots.push(appRoot);
	return useEmptyServerModules(
		await finalizeEcoPagesConfig({ rootDir: appRoot }, { globalScriptResolution: 'browser-build' }),
	);
}

function writeFile(filePath: string, content = ''): void {
	mkdirSync(path.dirname(filePath), { recursive: true });
	writeFileSync(filePath, content);
}

function ledgerPath(appConfig: EcoPagesAppConfig): string {
	return path.join(getServerBundleOutputPaths(appConfig).serverOutdir, PRODUCTION_ASSET_LEDGER_FILENAME);
}

function readLedgerFile(appConfig: EcoPagesAppConfig): ProductionAssetLedgerFile {
	return JSON.parse(readFileSync(ledgerPath(appConfig), 'utf8')) as ProductionAssetLedgerFile;
}

/** Records `asset` as the app-wide build output of `dependency`, as `buildAppBrowserClient` does. */
function recordBuiltScript(appConfig: EcoPagesAppConfig, dependency: AssetDefinition, asset: ProcessedAsset): void {
	const ledger = requireAppRuntime(appConfig).processedAssets;
	ledger.record(dependency, asset);
	ledger.recordBrowserOutputs(asset.filepath ? [asset.filepath] : []);
	if (asset.filepath) writeFile(asset.filepath);
}

/** A renderer whose routes plan to `plan`; preparing them appends `event(routeFile)` to `events`. */
function createPlanningRenderer(plan: GroupedGraphBuildPlan, events: string[] = []) {
	return {
		planProductionRoutes: vi.fn(async (instances: PlannedRouteInstance[], _options?: unknown) => ({
			plan,
			prepare: async () => {
				for (const { routeFile } of instances) events.push(`prepare ${path.basename(path.dirname(routeFile))}`);
			},
			preparations: [],
		})),
	};
}

function createPlan(integrationName: string): GroupedGraphBuildPlan {
	return { integrationName, bundledScripts: [], pageClientEntries: [], deliveredStylesheets: [] };
}

/** Adds an Integration without global scripts whose resolution appends `resolve` to `events`. */
function addResolvingIntegration(appConfig: EcoPagesAppConfig, events: string[]) {
	const integration = {
		name: 'globals',
		getIntegrationDependencies: () => [],
		browserBuilt: () => undefined,
		refreshResolvedIntegrationDependencies: vi.fn(async () => {
			events.push('resolve');
		}),
	};
	appConfig.integrations.push(integration as never);
	return integration;
}

test('shouldPrebuildProductionPageBrowserGraphs is production-only', () => {
	vi.stubEnv('NODE_ENV', 'production');
	assert.equal(shouldPrebuildProductionPageBrowserGraphs(), true);

	vi.stubEnv('NODE_ENV', 'development');
	assert.equal(shouldPrebuildProductionPageBrowserGraphs(), false);
});

test('prebuildProductionPageBrowserGraphs deduplicates, sorts, and groups route instances by renderer', async () => {
	const appConfig = await createAppConfig();
	const reactRouteFile = path.join(appConfig.rootDir, 'pages/a/page.tsx');
	const litRouteFile = path.join(appConfig.rootDir, 'pages/b/page.tsx');
	const reactRouteParams = { slug: 'alpha' };
	const litRouteParams = { slug: 'beta' };
	const events: string[] = [];
	buildAppBrowserClientMock.mockImplementation(async () => {
		events.push('build');
	});
	const reactPlan = createPlan('react');
	const litPlan = createPlan('lit');
	const reactRenderer = createPlanningRenderer(reactPlan, events);
	const litRenderer = createPlanningRenderer(litPlan, events);
	const routeRendererFactory = {
		getPageRenderer: (routeFile: string) => (routeFile === reactRouteFile ? reactRenderer : litRenderer) as never,
	};
	addResolvingIntegration(appConfig, events);

	await prebuildProductionPageBrowserGraphs(
		appConfig,
		[
			{ routeFile: litRouteFile, params: litRouteParams },
			{ routeFile: reactRouteFile, params: reactRouteParams },
			{ routeFile: reactRouteFile, params: reactRouteParams },
		],
		routeRendererFactory,
	);

	assert.deepEqual(buildAppBrowserClientMock.mock.calls, [[appConfig, [reactPlan, litPlan], []]]);
	assert.deepEqual(reactRenderer.planProductionRoutes.mock.calls[0]?.[0], [
		{ routeFile: reactRouteFile, params: reactRouteParams },
	]);
	assert.deepEqual(litRenderer.planProductionRoutes.mock.calls[0]?.[0], [
		{ routeFile: litRouteFile, params: litRouteParams },
	]);
	assert.deepEqual(events, ['build', 'resolve', 'prepare a', 'prepare b']);
});

test('prebuildProductionPageBrowserGraphs writes the ledger once every planned route is prepared', async () => {
	const appConfig = await createAppConfig();
	const routeFile = path.join(appConfig.rootDir, 'pages/index/page.tsx');
	const preparedAsset: ProcessedAsset = {
		kind: 'stylesheet',
		filepath: path.join(appConfig.absolutePaths.distDir, 'assets/page.css'),
	};
	const stylesheet: AssetDefinition = {
		kind: 'stylesheet',
		source: 'file',
		filepath: path.join(appConfig.rootDir, 'src/page.css'),
	};
	const ledgerExistedWhenPrepared: boolean[] = [];
	const renderer = {
		planProductionRoutes: vi.fn(async () => ({
			plan: createPlan('react'),
			prepare: async () => {
				ledgerExistedWhenPrepared.push(existsSync(ledgerPath(appConfig)));
				requireAppRuntime(appConfig).processedAssets.record(stylesheet, preparedAsset);
			},
			preparations: [],
		})),
	};

	await prebuildProductionPageBrowserGraphs(appConfig, [{ routeFile }], { getPageRenderer: () => renderer as never });

	const ledger = readLedgerFile(appConfig);
	assert.deepEqual(ledgerExistedWhenPrepared, [false]);
	assert.equal(ledger.version, 11);
	assert.equal('plannedRoutes' in ledger, false);
	assert.ok(ledger.entries.some((entry) => entry.asset.filepath === 'client/assets/page.css'));
});

test('prebuildProductionPageBrowserGraphs records the browser build when no route could be planned', async () => {
	const appConfig = await createAppConfig();
	const routeFile = path.join(appConfig.rootDir, 'pages/[slug].tsx');
	const renderer = { planProductionRoutes: vi.fn(async () => undefined) };
	const events: string[] = [];
	addResolvingIntegration(appConfig, events);

	await prebuildProductionPageBrowserGraphs(appConfig, [{ routeFile, params: { slug: 'broken' } }], {
		getPageRenderer: () => renderer as never,
	});

	assert.equal(renderer.planProductionRoutes.mock.calls.length, 1);
	assert.deepEqual(buildAppBrowserClientMock.mock.calls, [[appConfig, [], []]]);
	assert.equal(existsSync(ledgerPath(appConfig)), true);
	assert.deepEqual(events, ['resolve']);
});

test('prebuildProductionPageBrowserGraphs filters, deduplicates, and routes partial exports by component owner', async () => {
	const appConfig = await createAppConfig();
	const partialFile = path.join(appConfig.rootDir, 'src/components/mixed.tsx');
	const reactIsland = Object.assign(() => '<button />', {
		config: { island: true as const, integration: 'react' },
	});
	const solidIsland = Object.assign(() => '<button />', {
		config: { island: { 'on:visible': true as const }, integration: 'solid' },
	});
	const plainComponent = Object.assign(() => '<p />', { config: { integration: 'react' } });
	vi.spyOn(requireAppRuntime(appConfig).moduleLoader, 'importModule').mockResolvedValue({
		default: reactIsland,
		ReactIsland: reactIsland,
		SolidIsland: solidIsland,
		PlainComponent: plainComponent,
		helper: () => 'not-a-component',
	});
	const events: string[] = [];
	buildAppBrowserClientMock.mockImplementation(async () => {
		events.push('build');
	});
	const reactPlan = createPlan('react');
	const solidPlan = createPlan('solid');
	const reactRenderer = {
		planProductionPartials: vi.fn(async () => ({
			plan: reactPlan,
			prepare: async () => void events.push('prepare react'),
			preparations: [],
		})),
	};
	const solidRenderer = {
		planProductionPartials: vi.fn(async () => ({
			plan: solidPlan,
			prepare: async () => void events.push('prepare solid'),
			preparations: [],
		})),
	};
	const fallbackRenderer = { planProductionPartials: vi.fn(async () => undefined) };

	await prebuildProductionPageBrowserGraphs(
		appConfig,
		[],
		{
			getPageRenderer: () => fallbackRenderer as never,
			getExplicitViewRenderer: (name) =>
				(name === 'react' ? reactRenderer : name === 'solid' ? solidRenderer : null) as never,
		},
		{ partialExports: new Map([[partialFile, ['default', 'ReactIsland', 'SolidIsland', 'PlainComponent']]]) },
	);

	assert.deepEqual(reactRenderer.planProductionPartials.mock.calls, [[[reactIsland, plainComponent]]]);
	assert.deepEqual(solidRenderer.planProductionPartials.mock.calls, [[[solidIsland]]]);
	assert.equal(fallbackRenderer.planProductionPartials.mock.calls.length, 0);
	assert.deepEqual(buildAppBrowserClientMock.mock.calls, [[appConfig, [reactPlan, solidPlan], []]]);
	assert.deepEqual(events, ['build', 'prepare react', 'prepare solid']);
});

test('clearProductionPageBrowserGraphSession clears production session records and the ledger file', async () => {
	const appConfig = await createAppConfig();
	const runtime = requireAppRuntime(appConfig);
	runtime.processedAssets.recordBrowserOutputs([path.join(appConfig.absolutePaths.distDir, 'assets/old.js')]);
	writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));
	const clearSpy = vi.spyOn(runtime.pageBrowserGraphSession, 'clearPolicyRecords');

	clearProductionPageBrowserGraphSession(appConfig);

	assert.equal(clearSpy.mock.calls.length, 1);
	assert.equal(clearSpy.mock.calls[0]?.[0], 'production');
	assert.equal(runtime.processedAssets.hasBrowserBuild, false);
	assert.equal(existsSync(ledgerPath(appConfig)), false);
});

test('restoreProductionBrowserBuild restores and seals the asset ledger and HTML module scripts for start', async () => {
	const appConfig = await createAppConfig();
	const island: AssetDefinition = {
		kind: 'script',
		source: 'content',
		content: 'import "./island.ts";',
		position: 'head',
	};
	const islandAsset: ProcessedAsset = {
		filepath: path.join(appConfig.absolutePaths.distDir, 'assets/island.js'),
		srcUrl: '/assets/island.js',
		kind: 'script',
	};
	const htmlPageFile = path.join(appConfig.absolutePaths.pagesDir, 'docs.html');
	const htmlScriptFile = path.join(appConfig.absolutePaths.srcDir, 'document.ts');
	writeFile(htmlPageFile, '<script type="module" src="../document.ts"></script>');
	writeFile(htmlScriptFile, 'export const documentScript = true;');
	writeFile(path.join(appConfig.absolutePaths.distDir, 'assets/document.js'));
	recordBuiltScript(appConfig, island, islandAsset);
	restorePrebuiltHtmlPageModuleScriptUrls(appConfig, new Map([['src/document.ts', '/assets/document.js']]));
	writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));
	const runtimeAppConfig = await createAppConfig(appConfig.rootDir);

	assert.deepEqual(await getPrebuiltHtmlPageModuleScriptUrls(runtimeAppConfig), new Map());
	assert.equal(await restoreProductionBrowserBuild(runtimeAppConfig, { seal: true }), true);

	const runtime = requireAppRuntime(runtimeAppConfig);
	assert.equal(runtime.processedAssets.isSealed, true);
	assert.equal(buildAppBrowserClientMock.mock.calls.length, 0);
	assert.deepEqual(
		await getPrebuiltHtmlPageModuleScriptUrls(runtimeAppConfig),
		new Map([['src/document.ts', '/assets/document.js']]),
	);
	assert.equal(runtime.processedAssets.lookup(island)?.filepath, islandAsset.filepath);
});

test('restoreProductionBrowserBuild refuses to seal without a ledger, and the worker may restore none', async () => {
	const appConfig = await createAppConfig();

	await assert.rejects(
		restoreProductionBrowserBuild(appConfig, { seal: true }),
		/asset ledger is missing\. Run `ecopages build` again\./,
	);
	assert.equal(await restoreProductionBrowserBuild(appConfig, { seal: false }), false);
	assert.equal(requireAppRuntime(appConfig).processedAssets.isSealed, false);
});

test.each([7, 10])(
	'restoreProductionBrowserBuild refuses a ledger in format %i, naming both formats',
	async (version) => {
		const appConfig = await createAppConfig();
		writeProductionAssetLedger(appConfig, new Map());
		writeFileSync(ledgerPath(appConfig), JSON.stringify({ ...readLedgerFile(appConfig), version }));

		await expect(
			restoreProductionBrowserBuild(await createAppConfig(appConfig.rootDir), { seal: true }),
		).rejects.toThrow(
			`dist/server/processed-assets.json was written by another version of Ecopages (format ${version}; this version reads format 11). Run \`ecopages build\` again.`,
		);
	},
);

test('restoreProductionBrowserBuild hands start the declared keys the build could not join, which it then reads', async () => {
	const appConfig = await createAppConfig();
	const root = path.fromNative(realpathSync(appConfig.rootDir));
	writeFile(path.join(root, 'node_modules/kit/package.json'), JSON.stringify({ name: 'kit', version: '1.0.0' }));
	writeFile(path.join(root, 'node_modules/kit/card.css'));
	const declared = requireAppRuntime(appConfig).sourceKeys.declared(
		'src/components',
		'../../node_modules/kit/card.css',
	);
	writeProductionAssetLedger(appConfig, new Map());
	rmSync(path.join(root, 'node_modules'), { recursive: true, force: true });
	const runtimeAppConfig = await createAppConfig(appConfig.rootDir);

	assert.equal(await restoreProductionBrowserBuild(runtimeAppConfig, { seal: true }), true);
	assert.equal(declared, 'package:kit@1.0.0/card.css');
	assert.equal(
		requireAppRuntime(runtimeAppConfig).sourceKeys.declared('src/components', '../../node_modules/kit/card.css'),
		declared,
	);
});

test('restoreProductionBrowserBuild leaves the ledger open for the Lit static-render worker', async () => {
	const appConfig = await createAppConfig();
	writeProductionAssetLedger(appConfig, new Map());
	const runtimeAppConfig = await createAppConfig(appConfig.rootDir);

	assert.equal(await restoreProductionBrowserBuild(runtimeAppConfig, { seal: false }), true);
	assert.equal(requireAppRuntime(runtimeAppConfig).processedAssets.isSealed, false);
});

test('restoreProductionBrowserBuild restores a non-React build moved to another folder', async () => {
	const parentDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'eco-moved-build-')));
	temporaryRoots.push(parentDir);
	const buildRoot = path.join(parentDir, 'built-here');
	const startRoot = path.join(parentDir, 'started-there');
	const memberFiles = ['src/a.script.ts'];
	for (const file of memberFiles) writeFile(path.join(buildRoot, file));
	/** The Page script route preparation bundles, an entry of the app-wide browser build. */
	const pageScriptUnder = (rootDir: string): AssetDefinition =>
		AssetFactory.createFileScript({
			filepath: path.join(rootDir, memberFiles[0]!),
			position: 'head',
			attributes: { type: 'module', defer: '' },
			groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName: 'page-a' },
		});
	const islandUnder = (rootDir: string): AssetDefinition => ({
		kind: 'script',
		source: 'file',
		filepath: path.join(rootDir, 'src/island.ts'),
		position: 'head',
	});
	const buildConfig = await createAppConfig(buildRoot);
	recordBuiltScript(buildConfig, pageScriptUnder(buildRoot), {
		filepath: path.join(buildConfig.absolutePaths.distDir, 'assets/client-page.js'),
		srcUrl: '/assets/client-page.js',
		kind: 'script',
	});
	recordBuiltScript(buildConfig, islandUnder(buildRoot), {
		filepath: path.join(buildConfig.absolutePaths.distDir, 'assets/client-island.js'),
		srcUrl: '/assets/client-island.js',
		kind: 'script',
	});
	writeFile(path.join(buildConfig.absolutePaths.distDir, 'assets/document.js'));
	writeFile(
		path.join(buildConfig.absolutePaths.pagesDir, 'docs.html'),
		'<script type="module" src="../document.ts"></script>',
	);
	writeFile(path.join(buildRoot, 'src/document.ts'), 'export const documentScript = true;');
	writeProductionAssetLedger(buildConfig, new Map([['src/document.ts', '/assets/document.js']]));
	assert.doesNotMatch(readFileSync(ledgerPath(buildConfig), 'utf8'), /built-here|\\\\/);
	renameSync(buildRoot, startRoot);
	const startConfig = await createAppConfig(startRoot);

	assert.equal(await restoreProductionBrowserBuild(startConfig, { seal: true }), true);

	const ledger = requireAppRuntime(startConfig).processedAssets;
	const restored = ledger.lookup(pageScriptUnder(startRoot));
	assert.equal(restored?.filepath, path.join(startConfig.absolutePaths.distDir, 'assets/client-page.js'));
	assert.equal(restored?.srcUrl, '/assets/client-page.js');
	assert.equal(ledger.lookup(islandUnder(startRoot))?.srcUrl, '/assets/client-island.js');
	assert.deepEqual(
		await getPrebuiltHtmlPageModuleScriptUrls(startConfig),
		new Map([['src/document.ts', '/assets/document.js']]),
	);
});

test('restoreProductionBrowserBuild refuses a ledger that keys sources outside the root by a relative path', async () => {
	const appConfig = await createAppConfig();
	writeProductionAssetLedger(appConfig, new Map());
	writeFileSync(ledgerPath(appConfig), JSON.stringify({ ...readLedgerFile(appConfig), version: 5 }));

	await assert.rejects(
		restoreProductionBrowserBuild(await createAppConfig(appConfig.rootDir), { seal: true }),
		/\(format 5; this version reads format 11\)\. Run `ecopages build` again\./,
	);
});

test.each(['shell', 'packaged'] as const)(
	'restoreProductionBrowserBuild rejects a missing output of a recorded %s, which a start replays unchecked',
	async (group) => {
		const appConfig = await createAppConfig();
		const bundle = path.join(appConfig.absolutePaths.distDir, 'assets/page-style.css');
		const asset: ProcessedAsset = { kind: 'stylesheet', filepath: bundle };
		const ledger = requireAppRuntime(appConfig).processedAssets;
		if (group === 'shell') ledger.recordShell('src/pages/index.tsx#a|built-in', [asset]);
		else ledger.recordPackaged('react:0123456789abcdef', [asset]);
		writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));

		await expect(
			restoreProductionBrowserBuild(await createAppConfig(appConfig.rootDir), { seal: true }),
		).rejects.toThrow(/missing output dist\/client\/assets\/page-style\.css/);
	},
);

test('restoreProductionBrowserBuild finds the HTML module script of a linked package after a move to another depth', async () => {
	const parentDir = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-moved-depth-'))));
	temporaryRoots.push(parentDir);
	const packageDir = path.join(parentDir, 'packages', 'ui');
	writeFile(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
	writeFile(path.join(packageDir, 'src/document.ts'));
	const buildRoot = path.join(parentDir, 'apps', 'site');
	const startRoot = path.join(parentDir, 'deploy', 'a', 'b', 'site');
	mkdirSync(path.join(buildRoot, 'src'), { recursive: true });
	symlinkSync(packageDir, path.join(buildRoot, 'src', 'ui'));
	const buildConfig = await createAppConfig(buildRoot);
	writeFile(path.join(buildConfig.absolutePaths.distDir, 'assets/document.js'));
	writeFile(
		path.join(buildConfig.absolutePaths.pagesDir, 'docs.html'),
		'<script type="module" src="../ui/src/document.ts"></script>',
	);
	writeProductionAssetLedger(
		buildConfig,
		new Map([['package:@acme/ui@1.0.0/src/document.ts', '/assets/document.js']]),
	);
	mkdirSync(path.dirname(startRoot), { recursive: true });
	renameSync(buildRoot, startRoot);
	rmSync(path.join(startRoot, 'src'), { recursive: true });
	rmSync(packageDir, { recursive: true });
	const startConfig = await createAppConfig(startRoot);

	assert.equal(await restoreProductionBrowserBuild(startConfig, { seal: true }), true);

	assert.deepEqual(
		await getPrebuiltHtmlPageModuleScriptUrls(startConfig),
		new Map([['package:@acme/ui@1.0.0/src/document.ts', '/assets/document.js']]),
	);
});

test('restoreProductionBrowserBuild leaves global scripts to its caller, which resolves them through the ledger', async () => {
	const appConfig = await createAppConfig();
	const globalScript: AssetDefinition = {
		kind: 'script',
		source: 'file',
		filepath: path.join(appConfig.rootDir, 'node_modules/lit-runtime/hydrate.ts'),
		position: 'head',
	};
	recordBuiltScript(appConfig, globalScript, {
		filepath: path.join(appConfig.absolutePaths.distDir, 'assets/client-hydrate.js'),
		srcUrl: '/assets/client-hydrate.js',
		kind: 'script',
	});
	writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));
	const runtimeAppConfig = await createAppConfig(appConfig.rootDir);
	const recordedWhenRefreshed: Array<ProcessedAsset | undefined> = [];
	const integration = {
		name: 'lit',
		getIntegrationDependencies: () => [{ ...globalScript }],
		refreshResolvedIntegrationDependencies: vi.fn(async () => {
			recordedWhenRefreshed.push(requireAppRuntime(runtimeAppConfig).processedAssets.lookup(globalScript));
		}),
	};
	runtimeAppConfig.integrations.push(integration as never);

	assert.equal(await restoreProductionBrowserBuild(runtimeAppConfig, { seal: true }), true);
	assert.equal(integration.refreshResolvedIntegrationDependencies.mock.calls.length, 0);

	await resolveIntegrationDependencies({ appConfig: runtimeAppConfig });

	assert.equal(integration.refreshResolvedIntegrationDependencies.mock.calls.length, 1);
	assert.equal(recordedWhenRefreshed[0]?.srcUrl, '/assets/client-hydrate.js');
});

test('restoreProductionBrowserBuild reuses outputs after HTML sources change', async () => {
	const appConfig = await createAppConfig();
	const htmlPageFile = path.join(appConfig.absolutePaths.pagesDir, 'docs.html');
	const htmlScriptFile = path.join(appConfig.absolutePaths.srcDir, 'document.ts');
	writeFile(htmlPageFile, '<script type="module" src="../document.ts"></script>');
	writeFile(htmlScriptFile, 'export const documentScript = true;');
	writeFile(path.join(appConfig.absolutePaths.distDir, 'assets/document.js'));
	restorePrebuiltHtmlPageModuleScriptUrls(appConfig, new Map([['src/document.ts', '/assets/document.js']]));
	writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));
	writeFile(htmlScriptFile, 'export const documentScript = false;');
	const runtimeAppConfig = await createAppConfig(appConfig.rootDir);

	assert.equal(await restoreProductionBrowserBuild(runtimeAppConfig, { seal: true }), true);
});

test('restoreProductionBrowserBuild rejects a missing HTML module-script output', async () => {
	const appConfig = await createAppConfig();
	restorePrebuiltHtmlPageModuleScriptUrls(appConfig, new Map([['src/document.ts', '/assets/missing.js']]));
	writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));
	const runtimeAppConfig = await createAppConfig(appConfig.rootDir);

	await expect(restoreProductionBrowserBuild(runtimeAppConfig, { seal: true })).rejects.toThrow(
		/missing output dist\/client\/assets\/missing\.js/,
	);
});

test('restoreProductionBrowserBuild rejects a missing shared chunk of the app-wide build', async () => {
	const appConfig = await createAppConfig();
	const sharedChunk = path.join(appConfig.absolutePaths.distDir, 'assets/shared-chunk.js');
	writeFile(sharedChunk);
	requireAppRuntime(appConfig).processedAssets.recordBrowserOutputs([sharedChunk]);
	writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));
	assert.deepEqual(readLedgerFile(appConfig).browserOutputs, ['client/assets/shared-chunk.js']);
	rmSync(sharedChunk);
	const runtimeAppConfig = await createAppConfig(appConfig.rootDir);

	await expect(restoreProductionBrowserBuild(runtimeAppConfig, { seal: true })).rejects.toThrow(
		/missing output dist\/client\/assets\/shared-chunk\.js/,
	);
});

test('a ledger file written by an earlier version asks for a new build', async () => {
	const appConfig = await createAppConfig();
	writeProductionAssetLedger(appConfig, await getPrebuiltHtmlPageModuleScriptUrls(appConfig));
	writeFileSync(ledgerPath(appConfig), JSON.stringify({ ...readLedgerFile(appConfig), version: 1 }));
	const runtimeAppConfig = await createAppConfig(appConfig.rootDir);

	await expect(restoreProductionBrowserBuild(runtimeAppConfig, { seal: true })).rejects.toThrow(
		/Run `ecopages build` again\./,
	);
});

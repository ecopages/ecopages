import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { appLogger } from '../../global/app-logger.ts';
import { path } from '@ecopages/file-system/path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { DEPENDENCY_ERRORS, DependencyResolverService, MAX_UNRECORDED_LIST_WARNINGS } from './dependency-resolver.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type {
	AssetDefinition,
	ContentScriptAsset,
	AssetResolver,
	ProcessedAsset,
} from '../../assets/asset-processing-service/index.ts';
import { APP_BROWSER_CLIENT_BUNDLE_ID, AssetFactory } from '../../assets/asset-processing-service/index.ts';
import type { EcoComponent, EcoComponentDependencies } from '../../types/contracts.ts';
import { getPendingLazyClientAssets, getResolvedLazyTriggers } from '../../eco/component-internal-state.ts';
import { collectPageClientPlan } from '../orchestration/ownership-graph/page-client-plan.ts';
import { UndeclaredComponentDependencyError } from '../../errors/undeclared-component-dependency-error.ts';
import { packagePageDependencies } from './page-dependency-bundling.ts';
import { deduplicateAssetDependencies } from '../../assets/asset-processing-service/asset-dependency-keys.ts';
import { bindComponentIdentity } from '../../eco/component-identity.ts';
import { SourceKeys } from '../../utils/source-key.ts';
import { createPartialAppConfig } from '../../__fixtures__/runtime/source-keys-runtime.ts';
import type { BuildRuntime } from '../../config/assembly/build-runtime.ts';
import { assertClassicInlineScript } from './inline-script-check.ts';

describe('DependencyResolverService', () => {
	const configAt = (rootDir: string) => createPartialAppConfig(rootDir, { srcDir: rootDir });
	const appConfig = configAt(path.resolve('/app'));

	it('should resolve dependency and lazy script paths', () => {
		const assetResolver = {
			processDependencies: vi.fn(async () => []),
		} as unknown as AssetResolver;
		const service = new DependencyResolverService(appConfig, assetResolver);

		expect(service.resolveDependencyPath(path.resolve('/app/components/card'), './style.css')).toBe(
			path.resolve('/app/components/card/style.css'),
		);
		expect(service.resolveLazyScripts(path.resolve('/app/components/card'), ['./client.ts', './widget.tsx'])).toBe(
			'/assets/components/card/client.js,/assets/components/card/widget.js',
		);
	});

	it('puts the Base Path before each lazy script URL', () => {
		const assetResolver: AssetResolver = {
			processDependencies: async () => [],
			processDependenciesInDeclarationOrder: async () => [],
		};
		const service = new DependencyResolverService(
			createPartialAppConfig(path.resolve('/app'), { srcDir: path.resolve('/app'), basePath: '/sub' }),
			assetResolver,
		);

		expect(service.resolveLazyScripts(path.resolve('/app/components/card'), ['./client.ts'])).toBe(
			'/sub/assets/components/card/client.js',
		);
	});

	it('finds a script of its own in a component or a same-Integration child, never in a Foreign Child', () => {
		const service = new DependencyResolverService(appConfig, {} as AssetResolver);
		const component = (id: string, integration: string, dependencies: EcoComponentDependencies): EcoComponent => {
			const value = (() => '') as EcoComponent;
			value.config = { identity: { id, file: path.resolve(`/app/${id}.tsx`), integration }, dependencies };
			return value;
		};
		const foreignIsland = component('foreign', 'react', { scripts: ['./foreign.js'] });
		const wrapper = component('wrapper', 'kita', { components: [foreignIsland] });
		const ownScriptChild = component('child', 'kita', { scripts: ['./child.script.ts'] });
		const host = component('host', 'kita', { components: [ownScriptChild] });

		expect(service.componentShipsScript(wrapper, 'kita')).toBe(false);
		expect(service.componentShipsScript(host, 'kita')).toBe(true);
		expect(service.componentShipsScript(foreignIsland, 'react')).toBe(true);
	});

	it('processes prepared graph nodes without recursively revisiting nested components', async () => {
		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;
		const service = new DependencyResolverService(appConfig, assetResolver);
		const child = (() => '<child />') as EcoComponent;
		child.config = {
			identity: { id: 'child', file: path.resolve('/app/child.tsx'), integration: 'react' },
			dependencies: { scripts: ['./child.js'] },
		};
		const parent = (() => '<parent />') as EcoComponent;
		parent.config = {
			identity: { id: 'parent', file: path.resolve('/app/parent.tsx'), integration: 'react' },
			dependencies: { scripts: ['./parent.js'], components: [child] },
		};

		vi.stubEnv('NODE_ENV', 'production');
		try {
			await service.processPreparedComponentDependencies([parent], 'react');
			expect(capturedDeps).toEqual([expect.objectContaining({ sourceKey: 'parent.js' })]);

			await service.processComponentDependencies([parent], 'react');

			expect(capturedDeps).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ sourceKey: 'parent.js' }),
					expect.objectContaining({ sourceKey: 'child.js' }),
				]),
			);
			expect(assetResolver.processDependencies).toHaveBeenCalledTimes(2);
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it('prepares lazy assets for foreign graph nodes without processing eager dependencies', () => {
		const processDependencies = vi.fn(async () => [] as ProcessedAsset[]);
		const assetResolver = { processDependencies } as unknown as AssetResolver;
		const service = new DependencyResolverService(appConfig, assetResolver);
		const component = (() => '<div />') as EcoComponent;
		component.config = {
			identity: { id: 'foreign-lazy', file: path.resolve('/app/foreign-lazy.tsx'), integration: 'lit' },
			dependencies: {
				scripts: [{ src: './lazy.ts', lazy: { 'on:idle': true } }, './eager.ts'],
			},
		};

		const entries = service.prepareLazyClientDependencies([component], 'lit');
		const plan = collectPageClientPlan([{ component }], 'kita');

		expect(entries).toHaveLength(1);
		expect(entries[0]).toEqual(
			expect.objectContaining({ source: 'file', sourceKey: 'lazy.ts', excludeFromHtml: true }),
		);
		expect(getPendingLazyClientAssets(component.config)).toEqual(entries);
		expect(plan.lazyClientEntries).toEqual(entries);
		expect(processDependencies).not.toHaveBeenCalled();
	});

	it('names a lazy entry after the component that declares it, whichever renderer collects it', () => {
		const service = new DependencyResolverService(appConfig, {
			processDependencies: vi.fn(async () => []),
		} as unknown as AssetResolver);
		const createLitComponent = () => {
			const component = (() => '<div />') as EcoComponent;
			component.config = {
				identity: {
					id: 'foreign-lazy-name',
					file: path.resolve('/app/foreign-lazy-name.tsx'),
					integration: 'lit',
				},
				dependencies: { scripts: [{ src: './lazy.ts', lazy: { 'on:idle': true } }] },
			};
			return component;
		};

		const [fromOwner] = service.prepareLazyClientDependencies([createLitComponent()], 'lit');
		const [fromHost] = service.prepareLazyClientDependencies([createLitComponent()], 'kitajs');

		expect(fromOwner).toEqual(expect.objectContaining({ name: expect.stringMatching(/^ecopages-lit-lazy-/) }));
		expect(fromHost).toEqual(fromOwner);
	});

	it('evicts a rejected production dependency result so the next render can retry', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const failure = new Error('temporary asset processing failure');
		const processDependencies = vi
			.fn()
			.mockRejectedValueOnce(failure)
			.mockResolvedValueOnce([] as ProcessedAsset[]);
		const assetResolver = { processDependencies } as unknown as AssetResolver;
		const service = new DependencyResolverService(appConfig, assetResolver);
		const component = (() => '<div />') as EcoComponent;
		component.config = {
			identity: { id: 'retry-dependency', file: path.resolve('/app/retry.tsx'), integration: 'react' },
			dependencies: { scripts: ['./client.ts'] },
		};

		try {
			await expect(service.processComponentDependencies([component], 'react')).rejects.toBe(failure);
			await expect(service.processComponentDependencies([component], 'react')).resolves.toEqual([]);

			expect(processDependencies).toHaveBeenCalledTimes(2);
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it('lets overlapping renders that share a lazy component each plan its lazy entries', async () => {
		const assetResolver = {
			processDependencies: vi.fn(async () => [] as ProcessedAsset[]),
		} as unknown as AssetResolver;
		const service = new DependencyResolverService(appConfig, assetResolver);
		const component = ((_) => '<table></table>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: { id: 'table', integration: 'react', file: path.resolve('/app/components/table/table.tsx') },
			dependencies: {
				scripts: [{ src: './table.client.ts', lazy: { 'on:interaction': 'click' } }],
			},
		};
		const finishRender = (plan: ReturnType<typeof collectPageClientPlan>) =>
			service.applyPendingLazyTriggers(
				plan.lazyClientEntries.map((entry) => ({
					kind: 'script',
					srcUrl: '/assets/components/table/table.client.js',
					attributes: entry.kind === 'script' ? entry.attributes : undefined,
				})) as ProcessedAsset[],
				plan.lazyConfigs,
			);

		await service.processComponentDependencies([component], 'react');
		await service.processComponentDependencies([component], 'react');
		const firstPlan = collectPageClientPlan([{ component }], 'react');
		finishRender(firstPlan);
		const secondPlan = collectPageClientPlan([{ component }], 'react');

		expect(firstPlan.lazyClientEntries).toHaveLength(1);
		expect(secondPlan.lazyClientEntries).toHaveLength(1);
		expect(secondPlan.lazyConfigs).toEqual([component.config]);
		expect(finishRender(secondPlan)).toEqual(finishRender(firstPlan));
	});

	it('should emit module dependencies as content scripts and resolve lazy triggers by default', async () => {
		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [
					{
						kind: 'script',
						sourceKey: 'components/table/table.client.ts',
						srcUrl: '/assets/components/table/table.client.js',
					},
				] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;
		const service = new DependencyResolverService(appConfig, assetResolver);

		const component = ((_) => '<table></table>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'table',
				integration: 'react',
				file: path.resolve('/app/components/table/table.tsx'),
			},
			dependencies: {
				scripts: [{ src: './table.client.ts', lazy: { 'on:interaction': 'click' } }],
			},
		};

		await service.processComponentDependencies([component], 'react');

		const hasInjector = capturedDeps.some(
			(dep) =>
				dep.kind === 'script' &&
				dep.source === 'node-module' &&
				dep.importPath === '@ecopages/scripts-injector',
		);
		expect(hasInjector).toBe(false);

		expect(getResolvedLazyTriggers(component.config)).toBeUndefined();
		expect(getPendingLazyClientAssets(component.config)).toHaveLength(1);
		const pendingLazy = getPendingLazyClientAssets(component.config)?.[0];
		expect(pendingLazy).toEqual(
			expect.objectContaining({
				groupedBundle: expect.objectContaining({ id: APP_BROWSER_CLIENT_BUNDLE_ID }),
			}),
		);

		service.applyPendingLazyTriggers(
			[
				{
					kind: 'script',
					srcUrl: '/assets/components/table/table.client.js',
					attributes: pendingLazy?.kind === 'script' ? pendingLazy.attributes : undefined,
				},
			],
			[component.config],
		);

		expect(getResolvedLazyTriggers(component.config)).toHaveLength(1);
		expect(getResolvedLazyTriggers(component.config)?.[0]?.rules).toEqual([
			{
				'on:interaction': {
					value: 'click',
					scripts: ['/assets/components/table/table.client.js'],
				},
			},
		]);

		await service.processComponentDependencies([component], 'kitajs');
		expect(getResolvedLazyTriggers(component.config)).toHaveLength(1);
		expect(getResolvedLazyTriggers(component.config)?.[0]?.rules).toEqual([
			{
				'on:interaction': {
					value: 'click',
					scripts: ['/assets/components/table/table.client.js'],
				},
			},
		]);
	});

	it('rejects a component that still declares modules', async () => {
		const service = new DependencyResolverService(appConfig, {
			processDependencies: vi.fn(async () => [] as ProcessedAsset[]),
		} as unknown as AssetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'removed-modules',
				integration: 'react',
				file: path.resolve('/app/components/removed-modules/component.tsx'),
			},
			dependencies: { modules: ['react-aria-components{Table}'] } as EcoComponentDependencies,
		};

		await expect(service.processComponentDependencies([component], 'react')).rejects.toThrow(
			/dependencies\.modules` was removed.*Browser Script.*explicitGraph/s,
		);
	});

	it('declares no script for an ecopages virtual import a component module imports', async () => {
		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;
		const service = new DependencyResolverService(appConfig, assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = bindComponentIdentity(
			{ id: 'component', integration: 'react', file: 'src/missing/component.tsx' },
			{},
			{ components: () => [], stylesheets: [] },
		);

		await service.processComponentDependencies([component], 'react');

		expect(capturedDeps.filter((dep) => dep.kind === 'script')).toEqual([]);
	});

	it('holds lazy client entries for the page client build instead of processing them with eager scripts', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-jsx-script-dedupe-')));
		const componentFile = path.join(tempDir, 'component.tsx');
		const widgetScript = path.join(tempDir, 'widget.script.ts');
		const siblingScript = path.join(tempDir, 'other.ts');
		const lazyScript = path.join(tempDir, 'lazy.ts');

		writeFileSync(componentFile, "import './widget.script';\nexport const Component = () => null;\n", 'utf-8');
		writeFileSync(widgetScript, 'export const widget = true;\n', 'utf-8');
		writeFileSync(siblingScript, 'export const other = true;\n', 'utf-8');
		writeFileSync(lazyScript, 'export const lazy = true;\n', 'utf-8');

		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;

		const service = new DependencyResolverService(configAt(tempDir), assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'imported-script',
				integration: 'ecopages-jsx',
				file: componentFile,
			},
			dependencies: {
				scripts: [
					'./widget.script.ts',
					'./other.ts',
					{ src: './lazy.ts', lazy: { 'on:interaction': 'click' } },
				],
			},
		};

		try {
			await service.processComponentDependencies([component], 'ecopages-jsx');

			const fileScripts = capturedDeps.filter(
				(dep): dep is Extract<AssetDefinition, { kind: 'script'; source: 'file' }> =>
					dep.kind === 'script' && dep.source === 'file',
			);
			const contentScripts = capturedDeps.filter(
				(dep): dep is Extract<AssetDefinition, { kind: 'script'; source: 'content' }> =>
					dep.kind === 'script' && dep.source === 'content',
			);

			expect(fileScripts).toEqual([
				expect.objectContaining({
					sourceKey: path.relative(tempDir, widgetScript),
				}),
				expect.objectContaining({
					sourceKey: path.relative(tempDir, siblingScript),
				}),
			]);

			expect(contentScripts).toHaveLength(0);

			const lazyEntry = getPendingLazyClientAssets(component.config)?.[0];

			expect(lazyEntry).toEqual(
				expect.objectContaining({
					source: 'file',
					sourceKey: path.relative(tempDir, lazyScript),
					excludeFromHtml: true,
					groupedBundle: expect.objectContaining({ id: APP_BROWSER_CLIENT_BUNDLE_ID }),
				}),
			);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('should not promote SSR-imported lazy ecopages-jsx scripts into the page bundle', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-jsx-lazy-imported-script-')));
		const componentFile = path.join(tempDir, 'component.tsx');
		const lazyScript = path.join(tempDir, 'theme-toggle.script.ts');

		writeFileSync(
			componentFile,
			"import './theme-toggle.script';\nexport const Component = () => null;\n",
			'utf-8',
		);
		writeFileSync(lazyScript, 'export const themeToggle = true;\n', 'utf-8');

		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;
		const assetProcessingIntegration = { name: 'ecopages-jsx' };
		const service = new DependencyResolverService(
			{
				...configAt(tempDir),
				integrations: [assetProcessingIntegration],
			} as EcoPagesAppConfig,
			assetResolver,
		);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'imported-lazy-script',
				integration: 'ecopages-jsx',
				file: componentFile,
			},
			dependencies: {
				scripts: [{ src: './theme-toggle.script.ts', lazy: { 'on:interaction': 'click' } }],
			},
		};

		try {
			await service.processComponentDependencies([component], 'ecopages-jsx');

			expect(assetResolver.processDependencies).toHaveBeenCalledWith([], assetProcessingIntegration);
			expect(capturedDeps).toEqual([]);
			expect(getPendingLazyClientAssets(component.config)).toHaveLength(1);
			expect(getPendingLazyClientAssets(component.config)?.[0]).toEqual(
				expect.objectContaining({
					source: 'file',
					sourceKey: path.relative(tempDir, lazyScript),
					excludeFromHtml: true,
				}),
			);
			expect(getPendingLazyClientAssets(component.config)?.[0]?.packageRole).toBeUndefined();
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('should ignore ecopages-jsx SSR imports that are not declared in dependencies', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-jsx-undeclared-import-')));
		const componentFile = path.join(tempDir, 'component.tsx');
		const declaredScript = path.join(tempDir, 'declared.ts');

		writeFileSync(
			componentFile,
			"import './theme-toggle.script';\nimport './not-declared.script';\nexport const Component = () => null;\n",
			'utf-8',
		);
		writeFileSync(declaredScript, 'export const declared = true;\n', 'utf-8');

		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;

		const service = new DependencyResolverService(configAt(tempDir), assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'undeclared-import',
				integration: 'ecopages-jsx',
				file: componentFile,
			},
			dependencies: {
				scripts: ['./declared.ts'],
			},
		};

		try {
			await service.processComponentDependencies([component], 'ecopages-jsx');

			const fileScripts = capturedDeps.filter(
				(dep): dep is Extract<AssetDefinition, { kind: 'script'; source: 'file' }> =>
					dep.kind === 'script' && dep.source === 'file',
			);

			expect(fileScripts).toHaveLength(1);
			expect(fileScripts[0]?.sourceKey).toBe(path.relative(tempDir, declaredScript));
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('should pass entry attributes and support inline stylesheet content', async () => {
		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;

		const service = new DependencyResolverService(appConfig, assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'attrs-inline',
				integration: 'react',
				file: path.resolve('/app/components/attrs-inline/component.tsx'),
			},
			dependencies: {
				scripts: [
					{
						src: './client.ts',
						attributes: {
							async: '',
							'data-script-id': 'main-client',
						},
					},
				],
				stylesheets: [
					{
						src: './styles.css',
						attributes: {
							media: 'print',
						},
					},
					{
						content: 'body { background: red; }',
						attributes: {
							media: 'screen',
						},
					},
				],
			},
		};

		await service.processComponentDependencies([component], 'react');

		expect(
			capturedDeps.some((dep) => {
				if (dep.kind !== 'script' || dep.source !== 'file') return false;
				return (
					dep.sourceKey === 'components/attrs-inline/client.ts' &&
					dep.attributes?.type === 'module' &&
					dep.attributes?.defer === '' &&
					dep.attributes?.async === '' &&
					dep.attributes?.['data-script-id'] === 'main-client'
				);
			}),
		).toBe(true);

		expect(
			capturedDeps.some((dep) => {
				if (dep.kind !== 'stylesheet' || dep.source !== 'file') return false;
				return (
					dep.sourceKey === 'components/attrs-inline/styles.css' &&
					dep.attributes?.rel === 'stylesheet' &&
					dep.attributes?.media === 'print'
				);
			}),
		).toBe(true);

		expect(
			capturedDeps.some((dep) => {
				if (dep.kind !== 'stylesheet' || dep.source !== 'content') return false;
				return dep.content === 'body { background: red; }' && dep.attributes?.media === 'screen';
			}),
		).toBe(true);
	});

	it('should collapse bundleable page stylesheets and scripts into page-owned assets', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-page-bundle-')));
		const componentFile = path.join(tempDir, 'component.tsx');
		const stylesheetA = path.join(tempDir, 'first.css');
		const stylesheetB = path.join(tempDir, 'second.css');
		const scriptA = path.join(tempDir, 'first.ts');
		const scriptB = path.join(tempDir, 'second.ts');

		writeFileSync(componentFile, 'export const Component = () => null;', 'utf-8');
		writeFileSync(stylesheetA, '.first { color: red; }', 'utf-8');
		writeFileSync(stylesheetB, '.second { color: blue; }', 'utf-8');
		writeFileSync(scriptA, 'export const first = true;', 'utf-8');
		writeFileSync(scriptB, 'export const second = true;', 'utf-8');

		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;

		const bundleAppConfig = {
			...configAt(tempDir),
			integrations: [
				{
					name: 'react',
					bundlesPageDependencies: true,
				} as unknown as EcoPagesAppConfig['integrations'][number],
			],
			absolutePaths: {
				srcDir: tempDir,
				distDir: path.join(tempDir, '.eco/public'),
			},
		} as EcoPagesAppConfig;

		const service = new DependencyResolverService(bundleAppConfig, assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'page-bundle',
				integration: 'react',
				file: componentFile,
			},
			dependencies: {
				stylesheets: ['./first.css', './second.css'],
				scripts: ['./first.ts', './second.ts'],
			},
		};

		try {
			await service.processComponentDependencies([component], 'react');

			expect(capturedDeps).toEqual([
				expect.objectContaining({
					kind: 'stylesheet',
					source: 'content',
					packageRole: 'page-style',
					content: '.first { color: red; }\n.second { color: blue; }',
					bundledSourceFilepaths: [stylesheetA, stylesheetB],
				}),
				expect.objectContaining({ kind: 'script', source: 'file', sourceKey: path.relative(tempDir, scriptA) }),
				expect.objectContaining({ kind: 'script', source: 'file', sourceKey: path.relative(tempDir, scriptB) }),
			]);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('keeps bundleable assets in order around stylesheets with custom attributes', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-page-order-')));
		const paths = ['first.css', 'screen.css', 'last.css'].map((file) => path.join(tempDir, file));

		try {
			for (const [index, filepath] of paths.entries()) {
				writeFileSync(filepath, `.example { order: ${index}; }`, 'utf-8');
			}

			const dependencies = [
				AssetFactory.createFileStylesheet({ filepath: paths[0]!, attributes: { rel: 'stylesheet' } }),
				AssetFactory.createFileStylesheet({
					filepath: paths[1]!,
					attributes: { rel: 'stylesheet', media: 'screen' },
				}),
				AssetFactory.createFileStylesheet({ filepath: paths[2]!, attributes: { rel: 'stylesheet' } }),
			];
			const packaged = packagePageDependencies(dependencies, true, new SourceKeys(tempDir));
			const packagedPaths = packaged.flatMap((dependency) =>
				dependency.bundledSourceFilepaths?.length
					? dependency.bundledSourceFilepaths
					: dependency.source === 'file'
						? [dependency.filepath]
						: [],
			);

			expect(packagedPaths).toEqual(paths);
		} finally {
			vi.unstubAllEnvs();
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('keeps a package stylesheet out of the Page stylesheet bundle, in order', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-page-package-css-')));
		const paths = ['first.css', 'second.css', 'package.css', 'fourth.css', 'fifth.css'].map((file) =>
			path.join(tempDir, file),
		);

		try {
			for (const [index, filepath] of paths.entries()) {
				writeFileSync(filepath, `.example { order: ${index}; }`, 'utf-8');
			}

			const dependencies = paths.map((filepath, index) =>
				AssetFactory.createFileStylesheet({
					filepath,
					attributes: { rel: 'stylesheet' },
					...(index === 2 ? { fromPackage: 'some-lib/package.css' } : {}),
				}),
			);
			const packaged = deduplicateAssetDependencies(
				packagePageDependencies(dependencies, true, new SourceKeys(tempDir)),
				new SourceKeys(tempDir),
			);

			expect(packaged.map((dependency) => dependency.source)).toEqual(['content', 'file', 'content']);
			expect(packaged[1]).toMatchObject({ filepath: paths[2], fromPackage: 'some-lib/package.css' });
		} finally {
			vi.unstubAllEnvs();
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('keeps bundleable module scripts in order around a script with custom attributes', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-script-order-')));
		const paths = ['first.ts', 'integrity.ts', 'last.ts'].map((file) => path.join(tempDir, file));

		try {
			for (const [index, filepath] of paths.entries()) {
				writeFileSync(filepath, `export const order${index} = ${index};`, 'utf-8');
			}

			const dependencies = [
				AssetFactory.createFileScript({
					filepath: paths[0]!,
					position: 'head',
					attributes: { type: 'module', defer: '' },
				}),
				AssetFactory.createFileScript({
					filepath: paths[1]!,
					position: 'head',
					attributes: { type: 'module', defer: '', integrity: 'sha256-integrity' },
				}),
				AssetFactory.createFileScript({
					filepath: paths[2]!,
					position: 'head',
					attributes: { type: 'module', defer: '' },
				}),
			];
			const packaged = packagePageDependencies(dependencies, true, new SourceKeys(tempDir));
			const packagedPaths = packaged.flatMap((dependency) =>
				dependency.bundledSourceFilepaths?.length
					? dependency.bundledSourceFilepaths
					: dependency.source === 'file'
						? [dependency.filepath]
						: [],
			);

			expect(packagedPaths).toEqual(paths);
		} finally {
			vi.unstubAllEnvs();
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('retains identical stylesheet bundles on either side of an ordered stylesheet', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-page-order-repeat-')));
		const paths = ['first.css', 'second.css', 'screen.css', 'fourth.css', 'fifth.css'].map((file) =>
			path.join(tempDir, file),
		);
		const content = [
			'.example { color: orange; }',
			'.example { color: red; }',
			'.example { color: blue; }',
			'.example { color: orange; }',
			'.example { color: red; }',
		];

		try {
			for (const [index, filepath] of paths.entries()) writeFileSync(filepath, content[index]!, 'utf-8');

			const dependencies = [
				AssetFactory.createFileStylesheet({ filepath: paths[0]!, attributes: { rel: 'stylesheet' } }),
				AssetFactory.createFileStylesheet({ filepath: paths[1]!, attributes: { rel: 'stylesheet' } }),
				AssetFactory.createFileStylesheet({
					filepath: paths[2]!,
					attributes: { rel: 'stylesheet', media: 'screen' },
				}),
				AssetFactory.createFileStylesheet({ filepath: paths[3]!, attributes: { rel: 'stylesheet' } }),
				AssetFactory.createFileStylesheet({ filepath: paths[4]!, attributes: { rel: 'stylesheet' } }),
			];
			const packaged = packagePageDependencies(dependencies, true, new SourceKeys(tempDir));
			const deduplicated = deduplicateAssetDependencies(packaged, new SourceKeys(tempDir));

			expect(deduplicated).toHaveLength(3);
			expect(deduplicated[0]?.bundledSourceFilepaths).toEqual([paths[0], paths[1]]);
			expect(deduplicated[2]?.bundledSourceFilepaths).toEqual([paths[3], paths[4]]);
		} finally {
			vi.unstubAllEnvs();
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('should keep bundleable page stylesheets and scripts as file assets during development', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-page-style-dev-')));
		const componentFile = path.join(tempDir, 'component.tsx');
		const stylesheetA = path.join(tempDir, 'first.css');
		const stylesheetB = path.join(tempDir, 'second.css');
		const scriptA = path.join(tempDir, 'first.ts');
		const scriptB = path.join(tempDir, 'second.ts');

		writeFileSync(componentFile, 'export const Component = () => null;', 'utf-8');
		writeFileSync(stylesheetA, '.first { color: red; }', 'utf-8');
		writeFileSync(stylesheetB, '.second { color: blue; }', 'utf-8');
		writeFileSync(scriptA, 'export const first = true;', 'utf-8');
		writeFileSync(scriptB, 'export const second = true;', 'utf-8');

		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;

		const bundleAppConfig = {
			...configAt(tempDir),
			integrations: [
				{
					name: 'react',
					bundlesPageDependencies: true,
				} as unknown as EcoPagesAppConfig['integrations'][number],
			],
			absolutePaths: {
				srcDir: tempDir,
				distDir: path.join(tempDir, '.eco/public'),
			},
		} as EcoPagesAppConfig;

		const service = new DependencyResolverService(bundleAppConfig, assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'page-style-dev',
				integration: 'react',
				file: componentFile,
			},
			dependencies: {
				stylesheets: ['./first.css', './second.css'],
				scripts: ['./first.ts', './second.ts'],
			},
		};

		try {
			await service.processComponentDependencies([component], 'react');

			expect(capturedDeps).toEqual([
				expect.objectContaining({
					kind: 'stylesheet',
					source: 'file',
					sourceKey: path.relative(tempDir, stylesheetA),
				}),
				expect.objectContaining({
					kind: 'stylesheet',
					source: 'file',
					sourceKey: path.relative(tempDir, stylesheetB),
				}),
				expect.objectContaining({
					kind: 'script',
					source: 'file',
					sourceKey: path.relative(tempDir, scriptA),
				}),
				expect.objectContaining({
					kind: 'script',
					source: 'file',
					sourceKey: path.relative(tempDir, scriptB),
				}),
			]);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('should reject lazy script entry without src', async () => {
		const assetResolver = {
			processDependencies: vi.fn(async () => [] as ProcessedAsset[]),
		} as unknown as AssetResolver;

		const service = new DependencyResolverService(appConfig, assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'invalid-lazy-entry',
				integration: 'react',
				file: path.resolve('/app/components/invalid-lazy-entry/component.tsx'),
			},
			dependencies: {
				scripts: [
					{
						lazy: { 'on:idle': true },
					} as never,
				],
			},
		};

		await expect(service.processComponentDependencies([component], 'react')).rejects.toThrow(
			DEPENDENCY_ERRORS.LAZY_SCRIPT_MISSING_SRC,
		);
	});

	it('should reject a lazy script entry that carries content', async () => {
		const service = new DependencyResolverService(appConfig, {
			processDependencies: vi.fn(async () => [] as ProcessedAsset[]),
		} as unknown as AssetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'lazy-content-entry',
				integration: 'react',
				file: path.resolve('/app/components/lazy-content-entry/component.tsx'),
			},
			dependencies: {
				scripts: [{ lazy: { 'on:idle': true }, content: 'console.log(1)' } as never],
			},
		};

		await expect(service.processComponentDependencies([component], 'react')).rejects.toThrow(
			DEPENDENCY_ERRORS.LAZY_SCRIPT_MISSING_SRC,
		);
	});

	it('should resolve lazy triggers by group', async () => {
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				return deps.map((dep, index) => {
					const lazyKey = dep.attributes?.['data-eco-lazy-key'];
					const hasContent = dep.source === 'content' && typeof dep.content === 'string';
					const isLazyScript = dep.kind === 'script' && Boolean(lazyKey);
					const srcUrl = isLazyScript
						? hasContent
							? `/assets/lazy/content-${index}.js`
							: `/assets/lazy/file-${index}.js`
						: undefined;

					return {
						kind: dep.kind,
						filepath: dep.source === 'file' ? dep.filepath : undefined,
						attributes: dep.attributes,
						srcUrl,
					} as ProcessedAsset;
				});
			}),
		} as unknown as AssetResolver;

		const service = new DependencyResolverService(appConfig, assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'multi-lazy-groups',
				integration: 'lit',
				file: path.resolve('/app/components/multi-lazy-groups/component.tsx'),
			},
			dependencies: {
				scripts: [
					{ src: './idle.ts', lazy: { 'on:idle': true } },
					{ src: './visible.ts', lazy: { 'on:visible': '0.25' } },
				],
			},
		};

		await service.processComponentDependencies([component], 'lit');

		expect(getPendingLazyClientAssets(component.config)).toHaveLength(2);
		service.applyPendingLazyTriggers(
			(getPendingLazyClientAssets(component.config) ?? []).map((dep, index) => {
				const hasContent =
					dep.kind === 'script' && dep.source === 'content' && 'content' in dep && Boolean(dep.content);
				return {
					kind: 'script' as const,
					attributes: dep.kind === 'script' ? dep.attributes : undefined,
					srcUrl:
						hasContent && typeof dep.content === 'string' && !dep.content.startsWith('import ')
							? `/assets/lazy/content-${index}.js`
							: `/assets/lazy/file-${index}.js`,
				};
			}),
			[component.config],
		);
		expect(getResolvedLazyTriggers(component.config)).toHaveLength(1);

		const rules = getResolvedLazyTriggers(component.config)?.[0]?.rules ?? [];
		const idleRule = rules.find((rule) => 'on:idle' in rule);
		const visibleRule = rules.find((rule) => 'on:visible' in rule);

		expect(idleRule && 'on:idle' in idleRule ? idleRule['on:idle'].scripts[0] : undefined).toMatch(
			/^\/assets\/lazy\/file-\d+\.js$/,
		);
		expect(visibleRule && 'on:visible' in visibleRule ? visibleRule['on:visible'].scripts[0] : undefined).toMatch(
			/^\/assets\/lazy\/file-\d+\.js$/,
		);
	});

	it('should emit object-form content scripts as inline assets that no processor reads', async () => {
		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;

		const service = new DependencyResolverService(appConfig, assetResolver);
		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'html-shell',
				integration: 'react',
				file: path.resolve('/app/includes/html.tsx'),
			},
			dependencies: {
				scripts: [
					{
						content: '(function(){document.documentElement.dataset.theme="light";})()',
						attributes: { 'data-eco-script': 'theme' },
					},
					{
						content: '(function(){document.getElementById("banner").style.display="block";})()',
						attributes: { 'data-eco-script': 'announcement' },
					},
				],
			},
		};

		await service.processComponentDependencies([component], 'react');

		const inlineScripts = capturedDeps.filter(
			(dep): dep is ContentScriptAsset =>
				dep.kind === 'script' && dep.source === 'content' && dep.inline === true,
		);

		expect(inlineScripts).toHaveLength(2);
		expect(inlineScripts.every((s) => s.bundle === false)).toBe(true);
		expect(inlineScripts.every((s) => s.position === 'head')).toBe(true);
		expect(inlineScripts[0].attributes?.['data-eco-script']).toBe('theme');
		expect(inlineScripts[1].attributes?.['data-eco-script']).toBe('announcement');
		expect(inlineScripts[0].content).toContain('theme');
		expect(inlineScripts[1].content).toContain('banner');
	});

	it('fails an inline script that imports when the build runtime prepares the route, and parses none without one', async () => {
		const processDependencies = vi.fn(async () => [] as ProcessedAsset[]);
		const assetResolver = { processDependencies } as unknown as AssetResolver;
		const component = (() => '<div></div>') as EcoComponent;
		component.config = {
			identity: { id: 'shell', integration: 'react', file: path.resolve('/app/includes/html.tsx') },
			dependencies: { scripts: [{ content: "import theme from './theme.ts';" }] },
		};
		const buildConfig = createPartialAppConfig(
			path.resolve('/app'),
			{ srcDir: path.resolve('/app') },
			{ build: { checkInlineScript: assertClassicInlineScript } as unknown as BuildRuntime },
		);

		await expect(
			new DependencyResolverService(buildConfig, assetResolver).processComponentDependencies(
				[component],
				'react',
			),
		).rejects.toThrow('includes/html.tsx: an inline script declared with `content` uses `import` or `export`');
		await new DependencyResolverService(appConfig, assetResolver).processComponentDependencies(
			[component],
			'react',
		);
		expect(processDependencies).toHaveBeenCalledOnce();
	});

	it('should ignore undefined component entries when collecting nested dependencies', async () => {
		let capturedDeps: AssetDefinition[] = [];
		const assetResolver = {
			processDependencies: vi.fn(async (deps: AssetDefinition[]) => {
				capturedDeps = deps;
				return [] as ProcessedAsset[];
			}),
		} as unknown as AssetResolver;

		const service = new DependencyResolverService(appConfig, assetResolver);
		const nestedComponent = ((_) => '<button></button>') as EcoComponent<Record<string, unknown>>;
		nestedComponent.config = {
			identity: {
				id: 'theme-toggle',
				integration: 'react',
				file: path.resolve('/app/components/theme-toggle.tsx'),
			},
			dependencies: {
				scripts: ['./theme-toggle.client.ts'],
			},
		};

		const component = ((_) => '<div></div>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'page',
				integration: 'kitajs',
				file: path.resolve('/app/views/page.tsx'),
			},
			dependencies: {
				components: [undefined, nestedComponent] as unknown as EcoComponent[],
			},
		};

		await expect(
			service.processComponentDependencies([undefined as unknown as EcoComponent, component], 'kitajs'),
		).resolves.toEqual([]);

		expect(capturedDeps).toEqual([
			expect.objectContaining({
				kind: 'script',
				source: 'file',
				sourceKey: 'components/theme-toggle.client.ts',
			}),
		]);
	});

	it('should throw when dependencies.components contains a plain function', async () => {
		const assetResolver = {
			processDependencies: vi.fn(async () => []),
		} as unknown as AssetResolver;
		const service = new DependencyResolverService(appConfig, assetResolver);
		const plainChild = (() => '<child />') as EcoComponent;
		const component = ((_) => '<parent></parent>') as EcoComponent<Record<string, unknown>>;
		component.config = {
			identity: {
				id: 'parent',
				integration: 'kitajs',
				file: path.resolve('/app/components/parent.kita.tsx'),
			},
			dependencies: {
				components: [plainChild],
			},
		};

		await expect(service.processComponentDependencies([component], 'kitajs')).rejects.toThrow(
			UndeclaredComponentDependencyError,
		);
	});
	describe('bundleable script collection', () => {
		function createComponent(
			file: string,
			scripts: NonNullable<EcoComponentDependencies['scripts']>,
			integration = 'react',
		): EcoComponent {
			const component = (() => '<component />') as EcoComponent;
			component.config = {
				identity: { id: file, file, integration },
				dependencies: { scripts, stylesheets: ['./style.css'] },
			};
			return component;
		}

		it('returns the stylesheet files the components deliver without processing anything', () => {
			const processDependencies = vi.fn(async () => []);
			const service = new DependencyResolverService(appConfig, {
				processDependencies,
			} as unknown as AssetResolver);

			const stylesheets = service.collectDeliveredStylesheets(
				[createComponent(path.resolve('/app/card.tsx'), ['./card.script.ts'])],
				'react',
				true,
			);

			expect(processDependencies).not.toHaveBeenCalled();
			expect(stylesheets).toEqual([path.resolve('/app/style.css')]);
		});

		it('returns the bundleable scripts as prepared definitions without processing anything', () => {
			const processDependencies = vi.fn(async () => []);
			const service = new DependencyResolverService(appConfig, {
				processDependencies,
			} as unknown as AssetResolver);

			const scripts = service.collectBundleableScripts(
				[
					createComponent(path.resolve('/app/card.tsx'), [
						'./card.script.ts',
						{ content: 'void 0;' },
						{ src: './card.lazy.ts', lazy: { 'on:idle': true } },
					]),
				],
				'react',
				true,
			);

			expect(processDependencies).not.toHaveBeenCalled();
			expect(scripts).toEqual([
				expect.objectContaining({
					kind: 'script',
					source: 'file',
					sourceKey: 'card.script.ts',
				}),
			]);
		});
	});

	describe('a packaged dependency list in production', () => {
		const setup = () => {
			vi.stubEnv('NODE_ENV', 'production');
			const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-packaged-list-')));
			onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
			writeFileSync(path.join(rootDir, 'first.css'), '.first { color: red; }');
			writeFileSync(path.join(rootDir, 'second.css'), '.second { color: blue; }');
			const config = {
				...configAt(rootDir),
				integrations: [
					{
						name: 'react',
						bundlesPageDependencies: true,
					} as unknown as EcoPagesAppConfig['integrations'][number],
				],
			} as EcoPagesAppConfig;
			const outputs = (deps: AssetDefinition[]): ProcessedAsset[] =>
				deps.map((dep) => ({
					kind: 'stylesheet',
					filepath: path.join(
						rootDir,
						'dist/client',
						dep.source === 'file' && 'sourceKey' in dep ? `${dep.sourceKey}` : 'page.css',
					),
				}));
			const assetResolver = {
				processDependencies: vi.fn(async (deps: AssetDefinition[]) => outputs(deps)),
				processDependenciesInDeclarationOrder: vi.fn(async (deps: AssetDefinition[]) => outputs(deps)),
			} as unknown as AssetResolver;
			const page = (() => '') as EcoComponent;
			page.config = {
				identity: { id: 'page', integration: 'react', file: path.join(rootDir, 'page.tsx') },
				dependencies: { stylesheets: ['./first.css', './second.css'] },
			};
			const ledger = config.appRuntime!.processedAssets;
			return { rootDir, config, assetResolver, page, ledger };
		};

		it('records its processed result only while the build records, never for a shell resolved in declaration order', async () => {
			const { config, assetResolver, page, ledger } = setup();
			const service = new DependencyResolverService(config, assetResolver);
			const recordPackaged = vi.spyOn(ledger, 'recordPackaged');

			await service.processComponentDependencies([page], 'react');
			expect(recordPackaged).not.toHaveBeenCalled();

			ledger.beginBuildRecord();
			await service.processPreparedComponentDependencies([page], 'react', true);
			expect(recordPackaged).not.toHaveBeenCalled();

			const built = await service.processComponentDependencies([page], 'react');
			ledger.endBuildRecord();
			expect(recordPackaged).toHaveBeenCalledTimes(1);
			expect(built).toEqual([expect.objectContaining({ filepath: expect.stringMatching(/page\.css$/) })]);
		});

		it('serves a list the build never rendered one output per stylesheet at a sealed start, warning once', async () => {
			const { config, assetResolver, page, ledger } = setup();
			ledger.seal();
			const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
			const service = new DependencyResolverService(config, assetResolver);

			const first = await service.processComponentDependencies([page], 'react');
			await service.processComponentDependencies([page], 'react');

			expect(first.map((asset) => path.basename(asset.filepath!))).toEqual(['first.css', 'second.css']);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(String(warn.mock.calls[0]![0])).toContain('first.css, second.css');
		});

		it('warns once per run of stylesheets, however many unrendered lists hold it', async () => {
			const { rootDir, config, assetResolver, page, ledger } = setup();
			writeFileSync(path.join(rootDir, 'note.css'), '.note { color: green; }');
			ledger.seal();
			const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
			const service = new DependencyResolverService(config, assetResolver);
			const withNote = (() => '') as EcoComponent;
			withNote.config = {
				...page.config,
				dependencies: {
					stylesheets: ['./first.css', './second.css', { src: './note.css', attributes: { media: 'print' } }],
				},
			};

			await service.processComponentDependencies([page], 'react');
			await service.processComponentDependencies([withNote], 'react');

			expect(warn).toHaveBeenCalledTimes(1);
		});

		it('warns only once the stylesheets of a list are served, so a list that fails gives no warning', async () => {
			const { config, assetResolver, page, ledger } = setup();
			ledger.seal();
			const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
			vi.mocked(assetResolver.processDependencies).mockRejectedValueOnce(new Error('not built'));
			const service = new DependencyResolverService(config, assetResolver);

			await expect(service.processComponentDependencies([page], 'react')).rejects.toThrow('not built');
			expect(warn).not.toHaveBeenCalled();
			await service.processComponentDependencies([page], 'react');
			expect(warn).toHaveBeenCalledTimes(1);
		});

		it(`warns about at most ${MAX_UNRECORDED_LIST_WARNINGS} runs of stylesheets, however many a Dynamic Page returns`, async () => {
			const { rootDir, config, assetResolver, page, ledger } = setup();
			ledger.seal();
			const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
			const service = new DependencyResolverService(config, assetResolver);

			for (let index = 0; index <= MAX_UNRECORDED_LIST_WARNINGS; index++) {
				writeFileSync(path.join(rootDir, `extra-${index}.css`), `.extra-${index} {}`);
				const listed = (() => '') as EcoComponent;
				listed.config = {
					...page.config,
					dependencies: { stylesheets: ['./first.css', `./extra-${index}.css`] },
				};
				await service.processComponentDependencies([listed], 'react');
			}

			expect(warn).toHaveBeenCalledTimes(MAX_UNRECORDED_LIST_WARNINGS);
		});

		it('replays the list the build recorded at a sealed start', async () => {
			const { config, assetResolver, page, ledger } = setup();
			const service = new DependencyResolverService(config, assetResolver);
			ledger.beginBuildRecord();
			const built = await service.processComponentDependencies([page], 'react');
			ledger.endBuildRecord();
			ledger.seal();
			vi.mocked(assetResolver.processDependencies).mockClear();

			expect(await service.processComponentDependencies([page], 'react')).toEqual(built);
			expect(assetResolver.processDependencies).not.toHaveBeenCalled();
		});
	});
});

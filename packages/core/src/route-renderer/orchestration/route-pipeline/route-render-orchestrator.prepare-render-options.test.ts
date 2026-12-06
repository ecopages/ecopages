import { describe, expect, it, vi } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type {
	EcoComponent,
	EcoPageComponent,
	HtmlTemplateProps,
	PageBrowserGraphContribution,
	PageBrowserGraphContributionContext,
} from '../../../types/contracts.ts';
import { registerDiscoveredDependencies } from '../../../eco/discovered-dependencies.ts';
import { setResolvedLazyTriggers } from '../../../eco/component-internal-state.ts';
import { BuildInputDependencyIndex } from '../../../build/cache/build-input-dependency-index.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../../utils/app-runtime.ts';
import type { AppRuntime } from '../../../config/assembly/app-runtime.ts';
import { SessionPageBrowserGraphCache } from '../page-browser-graph/page-browser-graph-session.ts';
import type {
	AssetDefinition,
	AssetProcessingService,
	ProcessedAsset,
} from '../../../assets/asset-processing-service/index.ts';
import type { GroupedScriptBundle } from '../../../assets/asset-processing-service/assets.types.ts';
import type { OwnershipValidationService } from '../ownership-graph/ownership-validation.service.ts';
import { RouteRenderOrchestrator } from './route-render-orchestrator.ts';
import { createFlowRenderer, createRouteOptions } from './route-render-orchestrator.test-fixtures.ts';
import { eco } from '../../../eco/eco.ts';
import { createMiddleware } from '../../../middleware/create-middleware.ts';
import { resolvePageDependenciesFromContext } from '../../page-loading/resolved-page-dependencies.ts';
import { createSourceKeysRuntime } from '../../../__fixtures__/runtime/source-keys-runtime.ts';
import type { BuildRuntime } from '../../../config/assembly/build-runtime.ts';

type PageConfig = EcoPageComponent<Record<string, unknown>>['config'];
type GroupedContentScript = Extract<AssetDefinition, { kind: 'script'; source: 'content' }>;

function createPage(config?: PageConfig): EcoPageComponent<Record<string, unknown>> {
	return Object.assign(() => '<main>Page</main>', { config }) as unknown as EcoPageComponent<Record<string, unknown>>;
}

function createComponent(config: PageConfig): EcoComponent<Record<string, unknown>> {
	return Object.assign(() => '<aside>Component</aside>', { config }) as unknown as EcoComponent<
		Record<string, unknown>
	>;
}

function createScriptAsset(srcUrl: string, overrides: Partial<ProcessedAsset> = {}): ProcessedAsset {
	return { kind: 'script', srcUrl, position: 'head', ...overrides } as ProcessedAsset;
}

/** The asset as the page package lists an Integration's global script. */
function asGlobalScript(asset: ProcessedAsset): ProcessedAsset {
	return { ...asset, attributes: { ...asset.attributes, 'data-eco-global-script': '' } };
}

/**
 * Builds a {@link RouteRenderOrchestrator} over a recording `processDependencies` double.
 *
 * @remarks
 * `hmrEnabled` adds `getHmrManager`; leave it undefined for tests that never reach the page browser
 * graph cache. The default app config is a static-cache app with no integrations.
 */
function createOrchestrator(
	options: {
		integrations?: unknown[];
		appConfig?: Record<string, unknown>;
		processDependencies?: AssetProcessingService['processDependencies'];
		hmrEnabled?: boolean;
		orchestratorOptions?: ConstructorParameters<typeof RouteRenderOrchestrator>[2];
	} = {},
) {
	const processDependencies = vi.fn<AssetProcessingService['processDependencies']>(
		options.processDependencies ?? (async () => []),
	);
	const appConfig = {
		rootDir: path.resolve('/app'),
		cache: { defaultStrategy: 'static' },
		integrations: options.integrations ?? [],
		appRuntime: {
			build: {
				buildInputIndex: new BuildInputDependencyIndex(),
				pageBrowserGraphSession: new SessionPageBrowserGraphCache(),
			} as BuildRuntime,
			...createSourceKeysRuntime(path.resolve('/app')),
			layoutFiles: new Set<string>(),
		} as AppRuntime,
		...options.appConfig,
	} as unknown as EcoPagesAppConfig;
	const assetProcessingService = {
		processDependencies,
		...(options.hmrEnabled === undefined
			? {}
			: { getHmrManager: vi.fn(() => ({ isEnabled: () => options.hmrEnabled })) }),
	} as unknown as AssetProcessingService;

	return {
		appConfig,
		processDependencies,
		flow: new RouteRenderOrchestrator(appConfig, assetProcessingService, options.orchestratorOptions),
	};
}

function createReactIntegration(dependencies: ProcessedAsset[] = [], extra: Record<string, unknown> = {}) {
	return {
		name: 'react',
		getRenderer: vi.fn(),
		getResolvedIntegrationDependencies: () => dependencies,
		...extra,
	};
}

function createGroupedPageScriptDependency(
	file: string,
	groupedBundle: GroupedScriptBundle,
	content = `console.log("${file}")`,
): GroupedContentScript {
	return {
		kind: 'script',
		source: 'content',
		content,
		name: `${groupedBundle.entryName}-entry`,
		packageRole: 'page-script',
		groupedBundle,
	};
}

/**
 * Prepares routes through a react-owned orchestrator whose page browser graph contributes one
 * grouped content script per route.
 *
 * @remarks
 * `processDependencies` answers batches owned by the React Integration with one processed
 * asset per grouped script, so assertions read the asset a route received and how many batches
 * the orchestrator processed.
 */
function createGroupedHarness(options: {
	bundleFor: (file: string) => GroupedScriptBundle;
	srcUrl?: (bundle: GroupedScriptBundle) => string;
	contentFor?: (file: string) => string;
	hmrEnabled?: boolean;
}) {
	const srcUrl = options.srcUrl ?? ((bundle) => `/assets/${bundle.entryName}.js`);
	const reactIntegration = createReactIntegration([], { extensions: ['.tsx'] });
	const { flow, processDependencies } = createOrchestrator({
		integrations: [reactIntegration],
		appConfig: { absolutePaths: { pagesDir: path.resolve('/app/pages') } },
		hmrEnabled: options.hmrEnabled ?? false,
		processDependencies: async (dependencies, integration) =>
			integration === reactIntegration
				? dependencies
						.filter(
							(dependency): dependency is GroupedContentScript & { groupedBundle: GroupedScriptBundle } =>
								Boolean(
									dependency.kind === 'script' &&
									dependency.source === 'content' &&
									dependency.groupedBundle,
								),
						)
						.map((dependency) =>
							createScriptAsset(srcUrl(dependency.groupedBundle), {
								packageRole: 'page-script',
								groupedBundle: dependency.groupedBundle,
							}),
						)
				: [],
	});
	const collectPageBrowserGraphContribution = vi.fn(
		async (context: PageBrowserGraphContributionContext): Promise<PageBrowserGraphContribution> => ({
			dependencies: [
				createGroupedPageScriptDependency(
					context.file,
					options.bundleFor(context.file),
					options.contentFor?.(context.file),
				),
			],
		}),
	);

	return {
		processDependencies,
		collectPageBrowserGraphContribution,
		prepare: (file: string) =>
			flow.prepareRenderOptions(
				createRouteOptions(file),
				createFlowRenderer({ name: 'react', collectPageBrowserGraphContribution }),
			),
	};
}

const reactRouterBundleFor = (file: string): GroupedScriptBundle => ({
	id: 'react-router-pages',
	entryName: file.includes('dashboard') ? 'dashboard' : 'index',
});

describe('RouteRenderOrchestrator prepareRenderOptions', () => {
	it('should prepare dynamic render options and merge renderer-owned assets', async () => {
		const integrationDependency = createScriptAsset('/assets/react-runtime.js');
		const resolvedDependency = {
			kind: 'stylesheet',
			srcUrl: '/assets/page.css',
			position: 'head',
		} as ProcessedAsset;
		const pageDependency = createScriptAsset('/assets/page-entry.js');
		const { flow } = createOrchestrator({ integrations: [createReactIntegration([integrationDependency])] });
		const Nested = createComponent({
			integration: 'react',
			identity: { id: 'nested', file: path.resolve('/app/components/nested.tsx'), integration: 'react' },
		});
		const Page = createPage({ dependencies: { components: [Nested] } });
		Page.cache = 'dynamic';
		const collectPageBrowserGraphContribution = vi.fn(async () => ({ assets: [pageDependency] }));

		const result = await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/index.tsx'), {
				params: { slug: 'hello' },
				query: { preview: '1' },
				props: { title: 'Overridden title' },
				locals: { user: 'andee' },
			}),
			createFlowRenderer({
				Page,
				integrationSpecificProps: { layoutMode: 'full' },
				pageData: { props: { title: 'Hello' }, metadata: { title: 'Hello', description: 'Hello description' } },
				resolveDependencies: async () => [resolvedDependency],
				collectPageBrowserGraphContribution,
			}),
		);

		expect(collectPageBrowserGraphContribution).toHaveBeenCalledWith(
			expect.objectContaining({ params: { slug: 'hello' }, query: { preview: '1' }, props: undefined }),
		);
		expect(result.locals).toEqual({ user: 'andee' });
		expect(result.pageProps).toEqual({
			title: 'Overridden title',
			params: { slug: 'hello' },
			query: { preview: '1' },
		});
		expect((result as typeof result & { layoutMode?: string }).layoutMode).toBe('full');
		expect(result.pagePackage).toEqual(
			expect.objectContaining({
				assets: expect.arrayContaining([
					resolvedDependency,
					asGlobalScript(integrationDependency),
					pageDependency,
				]),
				pageBrowserGraph: {
					entryAssets: [pageDependency],
					chunkAssets: [],
				},
			}),
		);
	});

	it("keeps a Dynamic Page's request-derived props out of its Page Browser Graph, which is cached by Params and Query", async () => {
		const { flow } = createOrchestrator();
		const dependencies = vi.fn(async () => ({ components: [] }));
		const withUser = createMiddleware((_ctx, next) => next({ user: 'ada' }));
		const Page = eco.page({
			cache: 'dynamic',
			middleware: [withUser],
			props: async ({ locals }) => ({ user: locals.user }),
			dependencies,
			render: () => '<main>Account</main>',
		});
		const collectPageBrowserGraphContribution = vi.fn(async (_context: PageBrowserGraphContributionContext) => ({
			assets: [],
		}));
		const routeOptions = createRouteOptions(path.resolve('/app/pages/account.tsx'), {
			params: { id: '7' },
			query: { tab: 'billing' },
		});

		for (const user of ['ada', 'grace']) {
			await flow.prepareRenderOptions(
				routeOptions,
				createFlowRenderer({
					Page,
					pageData: { props: { user }, metadata: { title: 'Account', description: 'Account' } },
					collectPageBrowserGraphContribution,
					resolvePageDependencies: (context) => resolvePageDependenciesFromContext(context, 'string'),
				}),
			);
		}

		expect(dependencies.mock.calls).toEqual([
			[{ params: { id: '7' }, query: { tab: 'billing' } }],
			[{ params: { id: '7' }, query: { tab: 'billing' } }],
		]);
		expect(collectPageBrowserGraphContribution).toHaveBeenCalled();
		for (const [context] of collectPageBrowserGraphContribution.mock.calls) {
			expect(context.props).toBeUndefined();
		}
	});

	describe('source dependency paths', () => {
		it('adds registered route-module inputs to the cached HTML dependencies', async () => {
			const { flow, appConfig } = createOrchestrator();
			const routeFile = path.resolve('/app/pages/about.html');
			const routeHelper = path.resolve('/app/components/shared-title.ts');
			requireBuildRuntime(appConfig).buildInputIndex.register({ consumer: 'server-route-module', key: routeFile }, [
				routeFile,
				routeHelper,
			]);

			const result = await flow.prepareRenderOptions(
				createRouteOptions(routeFile),
				createFlowRenderer({
					Page: createPage({ identity: { id: 'about-page', file: routeFile, integration: 'string' } }),
				}),
			);

			expect(result.sourceDependencyPaths).toEqual(expect.arrayContaining([routeFile, routeHelper]));
			expect(requireBuildRuntime(appConfig).buildInputIndex.recordedWatchPaths()).toContain(routeHelper);
		});

		it('collects none in production, where nothing watches them', async () => {
			vi.stubEnv('NODE_ENV', 'production');
			const { flow, appConfig } = createOrchestrator();
			const routeFile = path.resolve('/app/pages/about.html');

			const result = await flow.prepareRenderOptions(
				createRouteOptions(routeFile),
				createFlowRenderer({
					Page: createPage({ identity: { id: 'about-page', file: routeFile, integration: 'string' } }),
				}),
			);

			expect(result.sourceDependencyPaths).toBeUndefined();
			expect(requireBuildRuntime(appConfig).buildInputIndex.recordedWatchPaths()).toEqual([]);
		});

		it('adds nested Component identity files', async () => {
			const { flow } = createOrchestrator();
			const Child = createComponent({
				identity: {
					id: 'counter',
					file: path.resolve('/app/src/components/counter.lit.tsx'),
					integration: 'string',
				},
			});

			const result = await flow.prepareRenderOptions(
				createRouteOptions(path.resolve('/app/src/pages/discovery.lit.tsx')),
				createFlowRenderer({
					Page: createPage({
						identity: {
							id: 'discovery',
							file: path.resolve('/app/src/pages/discovery.lit.tsx'),
							integration: 'string',
						},
						dependencies: { components: [Child] },
					}),
				}),
			);

			expect(result.sourceDependencyPaths).toEqual(
				expect.arrayContaining([
					path.resolve('/app/src/pages/discovery.lit.tsx'),
					path.resolve('/app/src/components/counter.lit.tsx'),
				]),
			);
		});

		it('adds the watch files a Page identity registers', async () => {
			const { flow, appConfig } = createOrchestrator();
			const identity = {
				id: 'discovery',
				file: path.resolve('/app/src/pages/discovery.lit.tsx'),
				integration: 'string',
			};
			const watchFiles = [
				'src/components/dependency-discovery/counter.lit.tsx',
				'src/components/dependency-discovery/barrel/index.ts',
			];
			registerDiscoveredDependencies(identity, { components: () => [], stylesheets: [], watchFiles });

			const result = await flow.prepareRenderOptions(
				createRouteOptions(identity.file),
				createFlowRenderer({ Page: createPage({ identity }) }),
			);

			const expected = expect.arrayContaining([
				identity.file,
				...watchFiles.map((file) => path.resolve('/app', file)),
			]);
			expect(result.sourceDependencyPaths).toEqual(expected);
			expect(requireBuildRuntime(appConfig).buildInputIndex.recordedWatchPaths()).toEqual(expected);
		});
	});

	it('includes integration dependencies from route-resolved page roots', async () => {
		const integrationDependency = createScriptAsset('/assets/lit-runtime.js');
		const pageDependency = { kind: 'stylesheet', srcUrl: '/assets/entry.css', position: 'head' } as ProcessedAsset;
		const { flow } = createOrchestrator({
			integrations: [{ ...createReactIntegration([integrationDependency]), name: 'lit' }],
		});
		const resolvedContent = createComponent({
			identity: { id: 'content', file: path.resolve('/app/content/intro.mdx'), integration: 'lit' },
		});

		const result = await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/docs/[...slug].tsx'), { params: { slug: ['intro'] } }),
			createFlowRenderer({
				resolvePageDependencies: async () => ({
					ownerFile: path.resolve('/app/content/intro.mdx'),
					components: [resolvedContent],
					contribution: { assets: [pageDependency] },
				}),
			}),
		);

		expect(result.pageDependencyComponents).toEqual([resolvedContent]);
		expect(result.pagePackage).toEqual(
			expect.objectContaining({
				assets: expect.arrayContaining([asGlobalScript(integrationDependency), pageDependency]),
			}),
		);
	});

	it('links the global injector bootstrap package when resolved lazy triggers are present', async () => {
		const fixtureRootDir = path.join(path.cwd(), 'playground/react');
		const ownerIntegration = { name: 'string' };
		const { flow, processDependencies } = createOrchestrator({
			integrations: [ownerIntegration],
			appConfig: { rootDir: fixtureRootDir, absolutePaths: { projectDir: fixtureRootDir } },
			processDependencies: async (dependencies) =>
				dependencies.map((dependency) => ({
					kind: dependency.kind,
					position: dependency.position,
					attributes: dependency.attributes,
					content: dependency.source === 'content' ? dependency.content : undefined,
					inline: dependency.inline,
					packageRole: dependency.packageRole,
				})) as ProcessedAsset[],
		});
		const Page = createPage({});
		setResolvedLazyTriggers(Page.config!, [
			{
				triggerId: 'eco-trigger-theme-toggle',
				rules: [{ 'on:interaction': { value: 'click', scripts: ['/assets/lazy-theme-toggle.js'] } }],
			},
		]);

		await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/index.tsx')),
			createFlowRenderer({ Page }),
		);

		expect(processDependencies).toHaveBeenCalledOnce();
		expect(processDependencies).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({
					name: 'ecopages-global-injector-bootstrap',
					source: 'node-module',
					importPath: '@ecopages/core/global-injector-bootstrap',
					attributes: { type: 'module' },
				}),
			]),
			ownerIntegration,
		);
	});

	it.each([
		{ hmr: 'disabled', hmrEnabled: false, expectedCollections: 1 },
		{ hmr: 'enabled', hmrEnabled: true, expectedCollections: 2 },
	])(
		'collects the page browser graph $expectedCollections time(s) across repeated route preparation when HMR is $hmr',
		async ({ hmrEnabled, expectedCollections }) => {
			const { flow, processDependencies } = createOrchestrator({
				hmrEnabled,
				processDependencies: async () => [createScriptAsset('/assets/page.js')],
			});
			const collectPageBrowserGraphContribution = vi.fn(async (): Promise<PageBrowserGraphContribution> => ({
				dependencies: [
					{
						kind: 'script',
						source: 'content',
						content: 'console.log("page")',
						name: 'page',
						attributes: { type: 'module' },
					},
				],
			}));
			const renderer = createFlowRenderer({ collectPageBrowserGraphContribution });
			const route = createRouteOptions(path.resolve('/app/pages/index.tsx'));

			await flow.prepareRenderOptions(route, renderer);
			await flow.prepareRenderOptions(route, renderer);

			expect(collectPageBrowserGraphContribution).toHaveBeenCalledTimes(expectedCollections);
			expect(processDependencies).toHaveBeenCalledOnce();
		},
	);

	it('threads the structured page browser graph through the returned page package', async () => {
		const entryAsset = createScriptAsset('/assets/page.js', { packageRole: 'page-script' });
		const chunkAsset = createScriptAsset('/assets/page.chunk.js', {
			position: 'body',
			packageRole: 'dynamic-chunk',
		});
		const { flow } = createOrchestrator({ hmrEnabled: false, processDependencies: async () => [entryAsset] });

		const result = await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/index.tsx')),
			createFlowRenderer({
				collectPageBrowserGraphContribution: async () => ({
					dependencies: [
						{
							kind: 'script',
							source: 'content',
							content: 'console.log("page")',
							name: 'page',
							attributes: { type: 'module' },
						},
					],
					assets: [chunkAsset],
				}),
			}),
		);

		expect(result.pagePackage).toEqual(
			expect.objectContaining({
				pageBrowserGraph: {
					entryAssets: [entryAsset],
					chunkAssets: [chunkAsset],
				},
				dynamicChunks: [chunkAsset],
				assets: [entryAsset, chunkAsset],
			}),
		);
	});

	describe('grouped page-browser assets', () => {
		it('resolves them per route without an app-wide browser build', async () => {
			const { prepare, processDependencies, collectPageBrowserGraphContribution } = createGroupedHarness({
				bundleFor: reactRouterBundleFor,
			});

			const firstResult = await prepare(path.resolve('/app/pages/index.tsx'));
			const secondResult = await prepare(path.resolve('/app/pages/dashboard.tsx'));

			expect(processDependencies).toHaveBeenCalledTimes(2);
			expect(processDependencies.mock.calls[0]?.[1]).toMatchObject({ name: 'react' });
			expect(collectPageBrowserGraphContribution).toHaveBeenCalledWith(
				expect.objectContaining({ file: path.resolve('/app/pages/dashboard.tsx') }),
			);
			expect(firstResult.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
				expect.objectContaining({ groupedBundle: { id: 'react-router-pages', entryName: 'index' } }),
			]);
			expect(secondResult.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
				expect.objectContaining({ groupedBundle: { id: 'react-router-pages', entryName: 'dashboard' } }),
			]);
		});

		it('keeps them scoped by bundle id when routes reuse the same entry name', async () => {
			vi.spyOn(fileSystem, 'glob').mockResolvedValue(['marketing.tsx', 'docs.tsx']);
			const { prepare } = createGroupedHarness({
				bundleFor: (file) => ({
					id: file.includes('marketing') ? 'marketing-layout' : 'docs-layout',
					entryName: 'index',
				}),
				srcUrl: (bundle) => `/assets/${bundle.id}-${bundle.entryName}.js`,
			});

			const marketingResult = await prepare(path.resolve('/app/pages/marketing.tsx'));
			const docsResult = await prepare(path.resolve('/app/pages/docs.tsx'));

			expect(marketingResult.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
				expect.objectContaining({
					srcUrl: '/assets/marketing-layout-index.js',
					groupedBundle: { id: 'marketing-layout', entryName: 'index' },
				}),
			]);
			expect(docsResult.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
				expect.objectContaining({
					srcUrl: '/assets/docs-layout-index.js',
					groupedBundle: { id: 'docs-layout', entryName: 'index' },
				}),
			]);
		});

		it('rebuilds them when the contribution fingerprint changes under HMR', async () => {
			vi.spyOn(fileSystem, 'glob').mockResolvedValue(['index.tsx', 'dashboard.tsx']);
			let groupedVersion = 1;
			const { prepare, processDependencies } = createGroupedHarness({
				hmrEnabled: true,
				bundleFor: reactRouterBundleFor,
				contentFor: (file) => `console.log("${file}-v${groupedVersion}")`,
				srcUrl: (bundle) => `/assets/${bundle.entryName}-v${groupedVersion}.js`,
			});

			const firstResult = await prepare(path.resolve('/app/pages/index.tsx'));
			groupedVersion = 2;
			const secondResult = await prepare(path.resolve('/app/pages/index.tsx'));

			expect(firstResult.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
				expect.objectContaining({ srcUrl: '/assets/index-v1.js' }),
			]);
			expect(secondResult.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
				expect.objectContaining({ srcUrl: '/assets/index-v2.js' }),
			]);
			expect(processDependencies).toHaveBeenCalledTimes(2);
		});

		it('processes only the current route grouped deps under HMR', async () => {
			vi.spyOn(fileSystem, 'glob').mockResolvedValue(['index.tsx', 'dashboard.tsx']);
			const { prepare, processDependencies, collectPageBrowserGraphContribution } = createGroupedHarness({
				hmrEnabled: true,
				bundleFor: reactRouterBundleFor,
			});

			await prepare(path.resolve('/app/pages/index.tsx'));

			expect(collectPageBrowserGraphContribution).toHaveBeenCalledOnce();
			expect(collectPageBrowserGraphContribution).toHaveBeenCalledWith(
				expect.objectContaining({ file: path.resolve('/app/pages/index.tsx') }),
			);
			const groupedCall = processDependencies.mock.calls.find((call) => call[1]?.name === 'react');
			expect(groupedCall?.[0]).toHaveLength(1);
			expect((groupedCall?.[0]?.[0] as { groupedBundle?: { entryName: string } })?.groupedBundle?.entryName).toBe(
				'index',
			);
		});
	});

	it('gives a static page no locals', async () => {
		const { flow } = createOrchestrator();

		const result = await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/index.tsx')),
			createFlowRenderer(),
		);

		expect(result.locals).toBeUndefined();
		expect(result.pageProps).not.toHaveProperty('locals');
	});

	it('skips undefined component entries while collecting integration dependencies and triggers', async () => {
		const integrationDependency = createScriptAsset('/assets/react-runtime.js');
		const { flow } = createOrchestrator({ integrations: [createReactIntegration([integrationDependency])] });
		const Nested = createComponent({
			integration: 'react',
			identity: { id: 'nested', file: path.resolve('/app/components/nested.tsx'), integration: 'react' },
		});
		const Page = createPage({ dependencies: { components: [undefined, Nested] as unknown as EcoComponent[] } });

		const result = await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/404.tsx')),
			createFlowRenderer({ Page }),
		);

		expect(result.pagePackage).toEqual(
			expect.objectContaining({ assets: [asGlobalScript(integrationDependency)] }),
		);
	});

	it('places the global scripts of a foreign Integration before the component scripts of the page', async () => {
		const hydrateSupport = createScriptAsset('/assets/lit-hydrate-support.js');
		const elementScript = createScriptAsset('/assets/lit-counter.script.js');
		const clientAsset = createScriptAsset('/assets/island-entry.js');
		const { flow } = createOrchestrator({
			integrations: [{ ...createReactIntegration([hydrateSupport]), name: 'lit' }],
		});
		const LitCounter = createComponent({
			integration: 'lit',
			identity: {
				id: 'lit-counter',
				file: path.resolve('/app/components/lit-counter.lit.tsx'),
				integration: 'lit',
			},
		});
		const Page = createPage({ dependencies: { components: [LitCounter] } });

		const result = await flow.prepareRenderOptions(createRouteOptions(path.resolve('/app/pages/index.kita.tsx')), {
			...createFlowRenderer({ name: 'kitajs', Page, resolveDependencies: async () => [elementScript] }),
			buildPageClientBrowserAssets: async () => ({ processedAssets: [clientAsset], lazyTriggers: [] }),
		});

		expect(result.pagePackage).toEqual(
			expect.objectContaining({ assets: [asGlobalScript(hydrateSupport), elementScript, clientAsset] }),
		);
	});

	it("reads the owner's global scripts from its plugin, in config order with the foreign ones", async () => {
		const hydrateSupport = createScriptAsset('/assets/lit-hydrate-support.js');
		const radiantHydrator = createScriptAsset('/assets/radiant-hydrator.js');
		const elementScript = createScriptAsset('/assets/lit-counter.script.js');
		const { flow } = createOrchestrator({
			integrations: [
				{ ...createReactIntegration([hydrateSupport]), name: 'lit' },
				{ ...createReactIntegration([radiantHydrator]), name: 'ecopages-jsx' },
			],
		});
		const LitCounter = createComponent({
			integration: 'lit',
			identity: {
				id: 'lit-counter',
				file: path.resolve('/app/components/lit-counter.lit.tsx'),
				integration: 'lit',
			},
		});
		const Page = createPage({ dependencies: { components: [LitCounter] } });

		const result = await flow.prepareRenderOptions(createRouteOptions(path.resolve('/app/pages/index.tsx')), {
			...createFlowRenderer({
				name: 'ecopages-jsx',
				Page,
				resolveDependencies: async () => [elementScript],
			}),
		});

		expect(result.pagePackage).toEqual(
			expect.objectContaining({
				assets: [asGlobalScript(hydrateSupport), asGlobalScript(radiantHydrator), elementScript],
			}),
		);
	});

	it('materializes page dependency assets from the prepared graph nodes', async () => {
		const { flow } = createOrchestrator();
		const Page = createPage();
		const child = createComponent({
			identity: {
				id: 'dependency-child',
				file: path.resolve('/app/dependencies/child.tsx'),
				integration: 'string',
			},
		});
		const dependency = createComponent({
			identity: {
				id: 'dependency-root',
				file: path.resolve('/app/dependencies/root.tsx'),
				integration: 'string',
			},
			dependencies: { components: [child] },
		});
		const pageDependency = createScriptAsset('/assets/page-dependency.js');
		const resolvePageDependencyContribution = vi.fn(async () => ({ assets: [pageDependency] }));

		const result = await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/index.tsx')),
			createFlowRenderer({
				Page,
				resolvePageDependencies: async () => ({
					ownerFile: path.resolve('/app/dependencies/root.tsx'),
					components: [dependency],
				}),
				resolvePageDependencyContribution,
			}),
		);

		expect(resolvePageDependencyContribution).toHaveBeenCalledWith({
			nodes: expect.arrayContaining([
				expect.objectContaining({ component: dependency }),
				expect.objectContaining({ component: child }),
			]),
			ownerFile: path.resolve('/app/dependencies/root.tsx'),
		});
		expect(result.pagePackage?.assets).toContain(pageDependency);
	});

	describe('ownership validation', () => {
		it('uses an injected ownership validation service when provided', async () => {
			const validateGraph = vi.fn(() => []);
			const { flow } = createOrchestrator({
				orchestratorOptions: {
					ownershipValidationService: { validateGraph } as unknown as OwnershipValidationService,
				},
			});
			const Page = createPage();
			const HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;

			await flow.prepareRenderOptions(
				createRouteOptions(path.resolve('/app/pages/index.tsx')),
				createFlowRenderer({ Page, HtmlTemplate }),
			);

			expect(validateGraph).toHaveBeenCalledOnce();
		});

		it('throws when injected ownership validation reports errors', async () => {
			const message =
				'[ecopages] Foreign child "missing-foreign-component" references unknown integration owner "missing-renderer".';
			const validateGraph = vi.fn(() => [
				{
					code: 'UNKNOWN_INTEGRATION_OWNER',
					message,
					componentId: 'missing-foreign-component',
					integrationName: 'missing-renderer',
				},
			]);
			const { flow } = createOrchestrator({
				orchestratorOptions: {
					ownershipValidationService: { validateGraph } as unknown as OwnershipValidationService,
				},
			});

			await expect(
				flow.prepareRenderOptions(
					createRouteOptions(path.resolve('/app/pages/index.tsx')),
					createFlowRenderer(),
				),
			).rejects.toThrow(message);
		});

		it('prepares render options when declared foreign dependencies are valid', async () => {
			const { flow } = createOrchestrator({
				integrations: [{ name: 'foreign-renderer', getRenderer: vi.fn() }],
			});
			const ForeignComponent = createComponent({
				integration: 'foreign-renderer',
				identity: {
					id: 'foreign-component',
					file: path.resolve('/app/components/foreign-component.tsx'),
					integration: 'foreign-renderer',
				},
			});
			const Layout = createComponent({
				identity: {
					id: 'layout-component',
					file: path.resolve('/app/layouts/default.tsx'),
					integration: 'string',
				},
				dependencies: { components: [ForeignComponent] },
			});
			const Page = createPage({
				layouts: [Layout],
				identity: { id: 'page-component', file: path.resolve('/app/pages/index.tsx'), integration: 'string' },
			});
			const HtmlTemplate = Object.assign(() => '<html></html>', {
				config: {
					identity: { id: 'html-template', file: path.resolve('/app/index.ts'), integration: 'string' },
				},
			}) as unknown as EcoComponent<HtmlTemplateProps>;

			const result = await flow.prepareRenderOptions(
				createRouteOptions(path.resolve('/app/pages/index.tsx')),
				createFlowRenderer({ Page, HtmlTemplate }),
			);

			expect(result).toEqual(expect.objectContaining({ Page, Layout, HtmlTemplate }));
		});
	});

	it('resolves dependencies from every file-backed layout tier in the stack', async () => {
		const { flow } = createOrchestrator({ integrations: [createReactIntegration()] });
		const OuterLayout = createComponent({
			integration: 'react',
			identity: { id: 'outer', file: path.resolve('/app/layouts/outer.tsx'), integration: 'react' },
		});
		const InnerLayout = createComponent({
			integration: 'react',
			identity: { id: 'inner', file: path.resolve('/app/layouts/inner.tsx'), integration: 'react' },
		});
		const Page = createPage({
			layouts: [OuterLayout, InnerLayout],
			layoutEntries: [{ component: OuterLayout }, { component: InnerLayout }],
		});
		const HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;
		const resolvedComponents: EcoComponent[] = [];

		await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/index.tsx')),
			createFlowRenderer({
				name: 'react',
				Page,
				HtmlTemplate,
				resolveDependencies: async (components) => {
					resolvedComponents.push(...(components as EcoComponent[]));
					return [];
				},
			}),
		);

		expect(resolvedComponents).toEqual([OuterLayout, InnerLayout]);
	});

	it('records the file of every Layout a Page references, wherever it lives', async () => {
		const { flow, appConfig } = createOrchestrator({ integrations: [createReactIntegration()] });
		const Shell = createComponent({
			integration: 'react',
			identity: { id: 'shell', file: path.resolve('/app/shells/app-shell.tsx'), integration: 'react' },
		});
		const Page = createPage({ layouts: [Shell], layoutEntries: [{ component: Shell }] });

		await flow.prepareRenderOptions(
			createRouteOptions(path.resolve('/app/pages/index.tsx')),
			createFlowRenderer({
				name: 'react',
				Page,
				HtmlTemplate: (() => '<html></html>') as EcoComponent<HtmlTemplateProps>,
			}),
		);

		expect([...requireAppRuntime(appConfig).layoutFiles]).toEqual([path.resolve('/app/shells/app-shell.tsx')]);
	});
});

import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, it, expect, onTestFinished, vi } from 'vitest';
import { getComponentIdentity } from '../../eco/component-identity.ts';
import { setResolvedLazyTriggers } from '../../eco/component-internal-state.ts';
import { eco } from '../../eco/eco.ts';
import { OwnershipValidationService } from './ownership-graph/ownership-validation.service.ts';
import { getComponentRenderContext, runWithComponentRenderContext } from '../../eco/component-render-context.ts';
import type { RouteRenderContextState } from './foreign-child/render-session.ts';
import {
	createIntegrationRenderer,
	IntegrationRenderer,
	type IntegrationRendererHookFactoryOptions,
} from './integration-renderer.ts';
import { collectPageClientPlan } from './ownership-graph/page-client-plan.ts';
import type { PreparedComponentGraphNode } from './ownership-graph/component-graph.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import type { AppModuleLoaderContract } from '../../build/server/app-module-loader.service.ts';
import type { StaticComponentRenders } from './static-component-renders.ts';
import type { AssetDefinition, AssetResolver, ProcessedAsset } from '../../assets/asset-processing-service/index.ts';
import type {
	ComponentRenderInput,
	EcoPagesElement,
	EcoPageFile,
	GetMetadata,
	GetProps,
	IntegrationRendererRenderOptions,
	RouteRendererBody,
	EcoComponent,
	EcoComponentDependencies,
	HtmlTemplateProps,
	PageBrowserGraphContribution,
	PageBrowserGraphContributionContext,
	IHmrManager,
} from '../../types/contracts.ts';
import type { EcoPageComponent } from '../../types/eco-api-types.ts';
import type { DynamicEcoPageComponent } from '../../types/contracts.ts';
import { MissingProductionServerModuleError } from '../../build/server/server-modules-manifest.ts';
import {
	TestIntegrationRenderer,
	createMockAppConfig,
	createEnabledHmrManager,
	createMockIntegrationPlugin,
	declaredPage,
	testAppConfig,
	testAssetService,
} from './integration-renderer.test-fixtures.ts';

/** The file or key a file asset names; a mocked processing service reads it, as the real one resolves either. */
function fileAssetName(asset: Extract<AssetDefinition, { source: 'file' }>): string {
	return asset.filepath === undefined ? asset.sourceKey : asset.filepath;
}

describe('IntegrationRenderer', () => {
	it('keeps route params and query authoritative over extra page props', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		const Page = ((props: Record<string, unknown>) => {
			const params = props.params as Record<string, string>;
			const query = props.query as Record<string, string>;
			return `<main>${params.slug}:${query.sort}:${String(props.title)}</main>`;
		}) as EcoComponent<Record<string, unknown>>;
		const HtmlTemplate = ((props: HtmlTemplateProps) =>
			`<html><body>${String(props.children ?? '')}</body></html>`) as EcoComponent<HtmlTemplateProps>;

		const html = await IntegrationRenderer.prototype.render.call(renderer, {
			file: path.resolve('/app/pages/posts/[slug].tsx'),
			params: { slug: 'current' },
			query: { sort: 'recent' },
			props: { params: { slug: 'stale' }, query: { sort: 'stale' }, title: 'from static props' },
			metadata: { title: 'Posts', description: 'Post details' },
			HtmlTemplate,
			Page,
			resolvedDependencies: [],
		} as IntegrationRendererRenderOptions);

		expect(String(html)).toContain('<main>current:recent:from static props</main>');
	});

	it('fails loadPageModule for a page module that still exports getStaticProps', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		renderer.PageModule = {
			default: (() => 'ok') as EcoComponent,
			getStaticProps: async () => ({ props: {} }),
		} as EcoPageFile;

		await expect(renderer.loadPageModule(path.resolve('/app/src/pages/index.tsx'))).rejects.toThrow(
			/\/app\/src\/pages\/index\.tsx exports getStaticProps.*migrating-from-staticprops-and-staticpaths/,
		);
	});

	it('creates a renderer from hooks without a renderer subclass', async () => {
		const renderComponent = vi.fn(async () => ({
			html: '<main>hook-rendered</main>',
			canAttachAttributes: false,
			integrationName: 'hooked',
		}));
		const HookRenderer = createIntegrationRenderer('hooked', { renderComponent });
		const renderer = new HookRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		const component = (() => '') as EcoComponent;

		expect(
			await renderer.renderComponent({
				component,
				props: {},
			}),
		).toEqual({
			html: '<main>hook-rendered</main>',
			canAttachAttributes: false,
			integrationName: 'hooked',
		});
		expect(renderComponent).toHaveBeenCalledOnce();
	});

	it('finalizes island attributes around hook-rendered components', async () => {
		const HookRenderer = createIntegrationRenderer('hooked', {
			renderComponent: async () => ({
				html: '<button>hook-rendered</button>',
				canAttachAttributes: true,
				integrationName: 'hooked',
			}),
		});
		const renderer = new HookRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		const component = (() => '') as EcoComponent;
		component.config = {
			identity: {
				id: 'hook-rendered',
				file: path.resolve('/app/components/hook-rendered.tsx'),
				integration: 'hooked',
			},
			dependencies: { scripts: ['./hook-rendered.js'] },
		};

		const result = await renderer.renderComponent({
			component,
			props: {},
			integrationContext: { componentInstanceId: 'hook-rendered:1' },
		});

		expect(result.rootAttributes).toEqual(
			expect.objectContaining({
				'data-eco-island': '',
				'data-eco-island-integration': 'hooked',
				'data-eco-component-id': 'hook-rendered:1',
			}),
		);
	});

	it('refuses a component that declares itself an island in an Integration that has none', async () => {
		const renderComponent = vi.fn(async () => ({
			html: '<b>static</b>',
			canAttachAttributes: true,
			integrationName: 'hooked',
		}));
		const HookRenderer = createIntegrationRenderer('hooked', { renderComponent });
		const renderer = new HookRenderer({ appConfig: testAppConfig, assetResolver: testAssetService });
		const component = (() => '') as EcoComponent;
		component.config = {
			identity: { id: 'clock', file: path.resolve('/app/components/clock.tsx'), integration: 'hooked' },
			island: true,
		};

		await expect(renderer.renderComponentWithForeignChildren({ component, props: {} })).rejects.toThrow(
			/clock\.tsx declares "island", and a hooked component cannot be one/,
		);
		expect(renderComponent).not.toHaveBeenCalled();
	});

	it('creates renderer hooks from each app-owned renderer configuration', async () => {
		const hookFactory = vi.fn((options) => ({
			renderComponent: async () => ({
				html: `<main>${options.appConfig.rootDir}</main>`,
				canAttachAttributes: false,
				integrationName: 'hooked',
			}),
		}));
		const HookRenderer = createIntegrationRenderer('hooked', hookFactory);
		const assetProcessingIntegration = { name: 'hooked' };
		const createRenderer = (rootDir: string) =>
			new HookRenderer({
				appConfig: { ...testAppConfig, rootDir } as EcoPagesAppConfig,
				assetResolver: testAssetService,
				assetProcessingIntegration,
			});
		const firstRenderer = createRenderer(path.resolve('/app/first'));
		const secondRenderer = createRenderer(path.resolve('/app/second'));
		const component = (() => '') as EcoComponent;
		const processDependencies = vi.spyOn(testAssetService, 'processDependencies');
		processDependencies.mockClear();

		const firstResult = await firstRenderer.renderComponent({ component, props: {} });
		const firstRenderAgain = await firstRenderer.renderComponent({ component, props: {} });
		const secondResult = await secondRenderer.renderComponent({ component, props: {} });
		const secondRenderAgain = await secondRenderer.renderComponent({ component, props: {} });
		const hookFactoryOptions = hookFactory.mock.calls[0][0];
		const resolveDependencies = hookFactoryOptions.resolveDependencies;

		expect(await resolveDependencies([])).toEqual([]);
		expect(hookFactoryOptions.resolveDependencyPath(path.resolve('/app/pages'), './style.css')).toBe(
			path.resolve('/app/pages/style.css'),
		);
		expect(processDependencies).toHaveBeenCalledOnce();
		expect(processDependencies).toHaveBeenCalledWith([], assetProcessingIntegration);

		expect(firstResult.html).toBe(`<main>${path.resolve('/app/first')}</main>`);
		expect(firstRenderAgain.html).toBe(`<main>${path.resolve('/app/first')}</main>`);
		expect(secondResult.html).toBe(`<main>${path.resolve('/app/second')}</main>`);
		expect(secondRenderAgain.html).toBe(`<main>${path.resolve('/app/second')}</main>`);
		expect(hookFactory).toHaveBeenCalledTimes(2);
	});

	it('merges a renderer-options hook factory over generated renderer hooks', async () => {
		const defaultRenderComponent = vi.fn(async () => ({
			html: '<main>default</main>',
			canAttachAttributes: false,
			integrationName: 'hooked',
		}));
		const configuredRenderComponent = vi.fn(async () => ({
			html: '<main>configured</main>',
			canAttachAttributes: false,
			integrationName: 'hooked',
		}));
		const optionsFactory = vi.fn((_options: IntegrationRendererHookFactoryOptions) => ({
			renderComponent: configuredRenderComponent,
		}));
		const HookRenderer = createIntegrationRenderer('hooked', { renderComponent: defaultRenderComponent });
		const renderer = new HookRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
			hooks: optionsFactory,
		});
		const component = (() => '') as EcoComponent;

		expect(
			await renderer.renderComponent({
				component,
				props: {},
			}),
		).toMatchObject({ html: '<main>configured</main>' });
		expect(optionsFactory).toHaveBeenCalledOnce();
		expect(optionsFactory.mock.calls[0]?.[0].hooks?.renderComponent).toBe(defaultRenderComponent);
		expect(optionsFactory.mock.calls[0]?.[0].resolveDependencies).toEqual(expect.any(Function));
		expect(defaultRenderComponent).not.toHaveBeenCalled();
		expect(configuredRenderComponent).toHaveBeenCalledOnce();
	});

	it('resolves queued children through the optional Integration hook', async () => {
		const foreignChildValue = { $$typeof: Symbol.for('react.element') };
		const renderComponent = vi.fn(async (input: ComponentRenderInput) => ({
			html: String(await (input.component as (props: Record<string, unknown>) => unknown)(input.props)),
			canAttachAttributes: true,
			integrationName: 'hooked',
		}));
		const renderQueuedChildren = vi.fn(async () => ({ html: '<strong>queued child</strong>' }));
		const foreignRender = vi.fn(async (input: ComponentRenderInput) => ({
			html: `<aside>${String(input.children ?? '')}</aside>`,
			canAttachAttributes: true,
			integrationName: 'foreign',
		}));
		const foreignRenderer = {
			name: 'foreign',
			renderComponentWithForeignChildren: foreignRender,
		};
		const HookRenderer = createIntegrationRenderer('hooked', { renderComponent, renderQueuedChildren });
		const renderer = new HookRenderer({
			appConfig: createMockAppConfig({
				integrations: [
					createMockIntegrationPlugin({
						name: 'foreign',
						getRenderer: () => foreignRenderer,
					}),
				],
			}),
			assetResolver: testAssetService,
		});
		const Foreign = eco.component({
			integration: 'foreign',
			render: (_props: { children?: unknown }) => '<aside>foreign</aside>',
		});
		const Host = eco.component({
			integration: 'hooked',
			dependencies: { components: [Foreign] },
			render: () => `<section>${String(Foreign({ children: foreignChildValue }))}</section>`,
		});

		const result = await renderer.renderComponentWithForeignChildren({ component: Host, props: {} });

		expect(renderQueuedChildren).toHaveBeenCalledWith(foreignChildValue, expect.any(Object), expect.any(Function));
		expect(renderComponent).toHaveBeenCalledOnce();
		expect(foreignRender).toHaveBeenCalledWith(
			expect.objectContaining({ children: '<strong>queued child</strong>' }),
		);
		expect(result.html).toBe('<section><aside><strong>queued child</strong></aside></section>');
	});

	it('prepares a planned route without running its data hooks again', async () => {
		const validateGraph = vi.spyOn(OwnershipValidationService.prototype, 'validateGraph');
		const props = vi.fn(async ({ params }: { params: Record<string, string> }) => ({
			slug: params.slug,
		}));
		const metadata = vi.fn(async ({ props }: { props: Record<string, unknown> }) => ({
			title: String(props.slug),
			description: 'Page description',
		}));
		const Page = Object.assign((() => 'page') as EcoPageComponent<Record<string, unknown>>, {
			props,
			metadata,
		});
		const pageDependency = (() => 'dependency') as EcoComponent;
		pageDependency.config = {
			identity: {
				id: 'dependency',
				file: path.resolve('/app/components/dependency.tsx'),
				integration: 'test-renderer',
			},
			dependencies: {},
		};
		const resolveDependencies = vi.fn(async () => ({ components: [pageDependency] }));
		Page.resolveDependencies = resolveDependencies;
		let preparedContributionHookCalls = 0;
		const renderer = new (class extends TestIntegrationRenderer {
			override async resolvePageDependencyContribution(input: {
				nodes: ReadonlyArray<PreparedComponentGraphNode>;
				ownerFile: string;
			}) {
				preparedContributionHookCalls += 1;
				return super.resolvePageDependencyContribution(input);
			}
		})({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		const routeFile = path.resolve('/app/pages/[slug].tsx');
		const params = { slug: 'captured' };
		renderer.PageModule = { default: Page };
		renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;

		const routesPlan = await renderer.planProductionRoutes([{ routeFile, params }]);
		await routesPlan?.prepare();

		expect(props).toHaveBeenCalledTimes(1);
		expect(metadata).toHaveBeenCalledTimes(1);
		expect(resolveDependencies).toHaveBeenCalledTimes(1);
		expect(preparedContributionHookCalls).toBe(1);
		expect(validateGraph).toHaveBeenCalledTimes(2);
		validateGraph.mockRestore();
	});

	it('continues grouped production prebuild after a route data hook fails', async () => {
		const routeFile = path.resolve('/app/pages/[slug].tsx');
		const failure = new Error('broken static props');
		const props: GetProps<{ slug: string }> = async ({ params }) => {
			const slug = String(params.slug);
			if (slug === 'broken') throw failure;
			return { slug };
		};
		const Page = (({ slug }: { slug: string }) => `<p>${slug}</p>`) as EcoPageComponent<{ slug: string }>;
		Page.props = props;
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		renderer.PageModule = { default: Page };
		renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;
		const onRouteFailure = vi.fn();

		const routesPlan = await renderer.planProductionRoutes(
			[
				{ routeFile, params: { slug: 'broken' } },
				{ routeFile, params: { slug: 'healthy' } },
			],
			{ onRouteFailure },
		);

		expect(onRouteFailure).toHaveBeenCalledOnce();
		expect(onRouteFailure.mock.calls[0]?.[0]).toEqual({ routeFile, params: { slug: 'broken' } });
		expect(onRouteFailure.mock.calls[0]?.[1]).toMatchObject({
			message: 'Error fetching props: broken static props',
			cause: failure,
		});
		expect(routesPlan?.plan.integrationName).toBe('test-renderer');
	});

	it('plans component scripts as definitions without changing a render that runs meanwhile', async () => {
		const routeFile = path.resolve('/app/pages/index.tsx');
		const appConfig = createMockAppConfig({ rootDir: path.resolve('/app') });
		const processDependencies = vi.fn(async (deps: AssetDefinition[]) =>
			deps.map((dep) => ({ kind: dep.kind, srcUrl: `/assets/${dep.kind}.js` }) as ProcessedAsset),
		);
		const Card = (() => '<div>card</div>') as EcoComponent;
		Card.config = {
			identity: { id: 'card', file: path.resolve('/app/components/card.tsx'), integration: 'test-renderer' },
			dependencies: { scripts: ['./card.script.ts'] },
		};
		const pendingProps: Array<() => void> = [];
		const Page = (() => 'page') as EcoPageComponent<Record<string, unknown>>;
		Page.config = {
			identity: { id: 'index', file: routeFile, integration: 'test-renderer', defaultPage: true },
			dependencies: { components: [Card] },
		};
		const propsStarted = new Promise<void>((resolveStarted) => {
			Page.props = async () => {
				resolveStarted();
				await new Promise<void>((resolveRelease) => pendingProps.push(resolveRelease));
				return {};
			};
		});
		const renderer = new (class extends TestIntegrationRenderer {
			processForRender(components: EcoComponent[]) {
				return this.processComponentDependencies(components, { preparedGraph: true });
			}
		})({
			appConfig,
			assetResolver: { processDependencies } as unknown as AssetResolver,
		});
		renderer.PageModule = { default: Page };
		renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;

		const planning = renderer.planProductionRoutes([{ routeFile }, { routeFile, params: { slug: 'other' } }]);
		await propsStarted;
		const resolvedDependencies = await renderer.processForRender([Card]);
		for (const release of pendingProps) release();
		const routesPlan = await planning;

		expect(resolvedDependencies).toEqual([{ kind: 'script', srcUrl: '/assets/script.js' }]);
		expect(routesPlan?.plan.bundledScripts).toEqual([
			expect.objectContaining({ kind: 'script', sourceKey: 'components/card.script.ts' }),
		]);
		expect(processDependencies).toHaveBeenCalledOnce();
	});

	it('processes planned page dependencies after the app-wide build', async () => {
		const routeFile = path.resolve('/app/pages/index.tsx');
		const appConfig = createMockAppConfig({ rootDir: path.resolve('/app') });
		const processDependencies = vi.fn(async (deps: AssetDefinition[]) =>
			deps.map((dep) => ({ kind: dep.kind, srcUrl: '/assets/card-built.js' }) as ProcessedAsset),
		);
		const Card = (() => '<div>card</div>') as EcoComponent;
		Card.config = {
			identity: { id: 'card', file: path.resolve('/app/components/card.tsx'), integration: 'test-renderer' },
			dependencies: { scripts: ['./card.script.ts'] },
		};
		const Page = (() => 'page') as EcoPageComponent<Record<string, unknown>>;
		Page.resolveDependencies = async () => ({ components: [Card] });
		const renderer = new TestIntegrationRenderer({
			appConfig,
			assetResolver: {
				processDependencies,
			} as unknown as AssetResolver,
		});
		renderer.PageModule = { default: Page };
		renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;

		const routesPlan = await renderer.planProductionRoutes([{ routeFile }]);
		const scriptProcessingCallsWhilePlanning = processDependencies.mock.calls.filter(([deps]) =>
			deps.some((dep) => dep.kind === 'script'),
		);
		await routesPlan?.prepare();

		expect(scriptProcessingCallsWhilePlanning).toEqual([]);
		expect(routesPlan?.plan.bundledScripts).toEqual([
			expect.objectContaining({ kind: 'script', sourceKey: 'components/card.script.ts' }),
		]);
		expect(processDependencies.mock.calls.flatMap(([deps]) => deps)).toContainEqual(
			expect.objectContaining({ kind: 'script', sourceKey: 'components/card.script.ts' }),
		);
	});

	it('plans what a contribution hook names without processing it, and processes it when the route is prepared', async () => {
		const routeFile = path.resolve('/app/pages/post.mdx');
		const appConfig = createMockAppConfig({ rootDir: path.resolve('/app') });
		const processDependencies = vi.fn(async (deps: AssetDefinition[]) =>
			deps.map(
				(dep) =>
					({
						kind: dep.kind,
						srcUrl:
							dep.source === 'file' && fileAssetName(dep).endsWith('ssr.script.ts')
								? '/assets/ssr.js'
								: '/assets/mdx.js',
					}) as ProcessedAsset,
			),
		);
		const mdxConfig = {
			identity: { id: 'post', file: routeFile, integration: 'test-renderer', defaultPage: true },
			dependencies: { scripts: ['./post.script.ts'] },
		};
		const ssrLazyScript: AssetDefinition = {
			kind: 'script',
			source: 'file',
			sourceKey: 'components/ssr.script.ts',
			position: 'head',
		};
		const Page = (() => 'page') as EcoPageComponent<Record<string, unknown>>;
		const renderer = new TestIntegrationRenderer({
			appConfig,
			assetResolver: {
				processDependencies,
			} as unknown as AssetResolver,
			hooks: {
				collectPageBrowserGraphContribution: async () => ({
					components: [{ config: mdxConfig }],
					bundledScripts: [ssrLazyScript],
				}),
			},
		});
		renderer.PageModule = { default: Page };
		renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;

		const routesPlan = await renderer.planProductionRoutes([{ routeFile }]);
		const scriptProcessingCallsWhilePlanning = processDependencies.mock.calls.filter(([deps]) =>
			deps.some((dep) => dep.kind === 'script'),
		);
		await routesPlan?.prepare();

		expect(scriptProcessingCallsWhilePlanning).toEqual([]);
		expect(routesPlan?.plan.bundledScripts).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ kind: 'script', sourceKey: 'pages/post.script.ts' }),
				expect.objectContaining({ kind: 'script', sourceKey: 'components/ssr.script.ts' }),
			]),
		);
		const processedScripts = processDependencies.mock.calls.flatMap(([deps]) => deps);
		expect(processedScripts).toContainEqual(
			expect.objectContaining({ kind: 'script', sourceKey: 'pages/post.script.ts' }),
		);
		expect(processedScripts).toContainEqual(ssrLazyScript);
	});

	describe('page client entries after an app-wide browser build', () => {
		const lazyComponent = (() => '<button>lazy</button>') as EcoComponent;
		lazyComponent.config = {
			identity: {
				id: 'lazy-template-component',
				file: path.resolve('/app/components/lazy-template.tsx'),
				integration: 'lit',
			},
		};
		const otherComponent = (() => '<button>other</button>') as EcoComponent;
		otherComponent.config = {
			identity: {
				id: 'other-template-component',
				file: path.resolve('/app/components/other-template.tsx'),
				integration: 'lit',
			},
		};
		const dependency: AssetDefinition = {
			kind: 'script',
			source: 'file',
			sourceKey: 'components/lazy-template.script.ts',
			name: 'lazy-template',
		};
		const otherDependency: AssetDefinition = {
			kind: 'script',
			source: 'file',
			sourceKey: 'components/other-template.script.ts',
			name: 'other-template',
		};
		const builtAsset = { kind: 'script', srcUrl: '/assets/template-client.js' } as ProcessedAsset;
		const integrationBuiltAsset = { kind: 'script', srcUrl: '/assets/integration-built.js' } as ProcessedAsset;
		const routeFile = path.resolve('/app/pages/products/[slug].tsx');

		function createBuiltRenderer() {
			const appConfig = createMockAppConfig({
				rootDir: path.resolve('/app'),
				integrations: [createMockIntegrationPlugin({ name: 'lit', getRenderer: () => ({}) })],
			});
			const ledger = requireAppRuntime(appConfig).processedAssets;
			ledger.record(dependency, builtAsset);
			ledger.recordBrowserOutputs([]);
			const renderedPageEntryAssets: ProcessedAsset[][] = [];
			const renderer = new (class extends TestIntegrationRenderer {
				override async render(options: IntegrationRendererRenderOptions<EcoPagesElement>) {
					renderedPageEntryAssets.push(options.pagePackage?.assets ?? []);
					return await super.render(options);
				}
			})({
				appConfig,
				assetResolver: testAssetService,
				hooks: {
					buildIslandClientAssets: async () => ({ processedAssets: [integrationBuiltAsset] }),
					collectAppBrowserClientBuildEntries: async (plan) =>
						plan.sourceComponents.includes(otherComponent)
							? [{ dependency: otherDependency }]
							: plan.sourceComponents.includes(lazyComponent)
								? [{ dependency }]
								: [],
				},
			});
			const Page = (() => 'page') as EcoPageComponent<Record<string, unknown>>;
			Page.resolveDependencies = async () => ({ components: [lazyComponent] });
			renderer.PageModule = { default: Page };
			renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;
			return { appConfig, renderer, renderedPageEntryAssets };
		}

		it('links the recorded output for any params of the route', async () => {
			const { renderer, renderedPageEntryAssets } = createBuiltRenderer();

			await renderer.execute({ file: routeFile, params: { slug: 'planned' } });
			await renderer.execute({ file: routeFile, params: { slug: 'new-product' } });

			expect(renderedPageEntryAssets).toHaveLength(2);
			for (const assets of renderedPageEntryAssets) {
				expect(assets).toContainEqual(expect.objectContaining({ srcUrl: '/assets/template-client.js' }));
			}
		});

		it('builds an entry the ledger does not record through the Integration', async () => {
			const { renderer } = createBuiltRenderer();
			const changedPlan = collectPageClientPlan([{ component: otherComponent }], 'test-renderer');

			const fallbackAssets = await renderer.buildPageClientBrowserAssets(changedPlan);

			expect(fallbackAssets.processedAssets).toEqual([integrationBuiltAsset]);
		});

		it('resolves lazy triggers from the recorded app browser client assets', async () => {
			const lazyClientComponent = (() => '<button>lazy</button>') as EcoComponent;
			lazyClientComponent.config = {
				identity: { id: 'lazy-component', file: path.resolve('/app/components/lazy.tsx'), integration: 'lit' },
				dependencies: { scripts: [{ src: './lazy.client.ts', lazy: { 'on:idle': true } }] },
			};
			const Page = (() => 'page') as EcoPageComponent<Record<string, unknown>>;
			Page.resolveDependencies = async () => ({ components: [lazyClientComponent] });
			const lazyRouteFile = path.resolve('/app/pages/lazy.tsx');
			const appConfig = createMockAppConfig({
				rootDir: path.resolve('/app'),
				integrations: [createMockIntegrationPlugin({ name: 'lit', getRenderer: () => ({}) })],
			});
			const renderer = new TestIntegrationRenderer({ appConfig, assetResolver: testAssetService });
			renderer.PageModule = { default: Page };
			renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;
			const routesPlan = await renderer.planProductionRoutes([{ routeFile: lazyRouteFile }]);
			const lazyEntry = routesPlan?.plan.pageClientEntries.find(
				({ dependency: entry }) => entry.kind === 'script' && Boolean(entry.attributes?.['data-eco-lazy-key']),
			);
			if (lazyEntry?.dependency.kind !== 'script') throw new Error('Expected a planned lazy script entry');
			const ledger = requireAppRuntime(appConfig).processedAssets;
			ledger.record(lazyEntry.dependency, {
				kind: 'script',
				srcUrl: '/assets/lazy-entry-hash.js',
				attributes: lazyEntry.dependency.attributes,
			});
			ledger.recordBrowserOutputs([]);

			const pageClientPlan = collectPageClientPlan([{ component: lazyClientComponent }], 'test-renderer');
			const result = await renderer.buildPageClientBrowserAssets(pageClientPlan);

			expect(result.lazyTriggers).toHaveLength(1);
			expect(result.lazyTriggers[0]?.rules).toEqual([{ 'on:idle': { scripts: ['/assets/lazy-entry-hash.js'] } }]);
		});
	});

	describe('route plans that skip the props hook', () => {
		const routeFile = path.resolve('/app/pages/posts/[slug].tsx');

		function plannerFor(Page: EcoPageComponent<Record<string, unknown>>) {
			Page.config = {
				integration: 'lit',
				identity: { id: 'route-plan-metadata', file: routeFile, integration: 'lit', defaultPage: true },
			};
			const renderer = new TestIntegrationRenderer({
				appConfig: {
					...testAppConfig,
					integrations: [createMockIntegrationPlugin({ name: 'lit', getRenderer: () => ({}) })],
				} as EcoPagesAppConfig,
				assetResolver: testAssetService,
			});
			renderer.PageModule = { default: Page };
			renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;
			return renderer;
		}

		function pageWithPropsMetadata(cache?: 'dynamic') {
			const metadata = vi.fn(async ({ props }: Parameters<GetMetadata>[0]) => ({
				title: (props as { post: { title: string } }).post.title,
				description: 'Post',
			}));
			const Page = (() => 'page') as EcoPageComponent<Record<string, unknown>>;
			Page.metadata = metadata;
			if (cache) Object.assign(Page, { cache });
			return { Page, metadata };
		}

		it('plans a Dynamic Page from paths without running metadata that reads props', async () => {
			const { Page, metadata } = pageWithPropsMetadata('dynamic');
			const renderer = plannerFor(Page);

			const plan = await renderer.planProductionRoutes([{ routeFile, params: { slug: 'hello' } }]);

			expect(plan).toBeDefined();
			expect(metadata).not.toHaveBeenCalled();
		});

		it('does not run metadata when the caller skips the props hook', async () => {
			const { Page, metadata } = pageWithPropsMetadata();
			const renderer = plannerFor(Page);

			const plan = await renderer.planProductionRoutes([
				{ routeFile, params: { slug: 'hello' }, skipPropsHook: true },
			]);

			expect(plan).toBeDefined();
			expect(metadata).not.toHaveBeenCalled();
		});
	});

	it('resolves the page dependencies of each render from its own props', async () => {
		const defaultDependency = (() => 'default') as EcoComponent;
		defaultDependency.config = {
			identity: {
				id: 'default',
				file: path.resolve('/app/components/default.tsx'),
				integration: 'test-renderer',
			},
			dependencies: {},
		};
		const overrideDependency = (() => 'override') as EcoComponent;
		overrideDependency.config = {
			identity: {
				id: 'override',
				file: path.resolve('/app/components/override.tsx'),
				integration: 'test-renderer',
			},
			dependencies: {},
		};
		const resolveDependencies = vi.fn(async ({ props }: { props: Record<string, unknown> }) => ({
			components: [props.variant === 'override' ? overrideDependency : defaultDependency],
		}));
		const defaultAsset = {
			kind: 'script',
			srcUrl: '/assets/default-dependency.js',
			position: 'head',
			packageRole: 'page-script',
		} as ProcessedAsset;
		const overrideAsset = {
			kind: 'script',
			srcUrl: '/assets/override-dependency.js',
			position: 'head',
			packageRole: 'page-script',
		} as ProcessedAsset;
		const Page = (() => 'page') as EcoPageComponent<Record<string, unknown>>;
		Page.resolveDependencies = resolveDependencies;
		const pageDependencyContributions: string[][] = [];
		const renderedPageEntryAssets: ProcessedAsset[][] = [];
		const renderer = new (class extends TestIntegrationRenderer {
			override async render(options: IntegrationRendererRenderOptions<EcoPagesElement>) {
				renderedPageEntryAssets.push(options.pagePackage?.pageBrowserGraph?.entryAssets ?? []);
				return await super.render(options);
			}

			override async resolvePageDependencyContribution(input: {
				nodes: ReadonlyArray<PreparedComponentGraphNode>;
				ownerFile: string;
			}) {
				const components = input.nodes.map((node) => node.component);
				pageDependencyContributions.push(
					components.flatMap((component) => {
						const id = getComponentIdentity(component)?.id;
						return id ? [id] : [];
					}),
				);
				const ids = components.flatMap((component) => {
					const id = getComponentIdentity(component)?.id;
					return id ? [id] : [];
				});
				return {
					assets: ids.map((id) => (id === 'override' ? overrideAsset : defaultAsset)),
				};
			}
		})({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		const routeFile = path.resolve('/app/pages/override-dependencies.tsx');
		renderer.PageModule = { default: Page };
		renderer.HtmlTemplate = (() => '<html></html>') as EcoComponent<HtmlTemplateProps>;

		await renderer.execute({ file: routeFile, params: {}, query: {} });
		expect(renderedPageEntryAssets.at(-1)).toEqual([defaultAsset]);
		await renderer.execute({ file: routeFile, params: {}, query: {}, props: { variant: 'override' } });

		expect(resolveDependencies).toHaveBeenCalledTimes(2);
		expect(resolveDependencies.mock.calls[1]?.[0].props).toEqual({ variant: 'override' });
		expect(pageDependencyContributions.at(-1)).toEqual(['override']);
		expect(renderedPageEntryAssets.at(-1)).toEqual([overrideAsset]);
	});

	it('keeps each concurrent page render on its own prepared page package', async () => {
		let active = 0;
		let maxActive = 0;
		let entered = 0;
		let releaseBoth: (() => void) | undefined;
		const gate = new Promise<void>((resolve) => {
			releaseBoth = resolve;
		});
		const HtmlTemplate = (() => 'html') as EcoComponent<HtmlTemplateProps>;

		const renderer = new (class extends TestIntegrationRenderer {
			protected override async importPageFile(file: string): Promise<EcoPageFile> {
				return declaredPage({ default: (() => 'page') as EcoComponent }, file, this.name);
			}

			override async collectPageBrowserGraphContribution(
				context: PageBrowserGraphContributionContext,
			): Promise<PageBrowserGraphContribution> {
				const pageAsset = context.file.endsWith('/a.tsx') ? 'page-a.js' : 'page-b.js';
				return { assets: [{ kind: 'script', position: 'head', srcUrl: `/assets/${pageAsset}` }] };
			}

			override async render() {
				active += 1;
				entered += 1;
				maxActive = Math.max(maxActive, active);
				await gate;
				active -= 1;
				return '<html><head></head><body>ok</body></html>';
			}
		})({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		renderer.HtmlTemplate = HtmlTemplate;

		const both = Promise.all([
			renderer.execute({ file: path.resolve('/app/pages/a.tsx'), params: {}, query: {} }),
			renderer.execute({ file: path.resolve('/app/pages/b.tsx'), params: {}, query: {} }),
		]);
		await vi.waitUntil(() => entered === 2);

		expect(maxActive).toBe(2);
		releaseBoth?.();
		const [pageA, pageB] = await both;
		const [htmlA, htmlB] = await Promise.all([
			new Response(pageA.body as BodyInit).text(),
			new Response(pageB.body as BodyInit).text(),
		]);
		expect(htmlA).toContain('/assets/page-a.js');
		expect(htmlA).not.toContain('/assets/page-b.js');
		expect(htmlB).toContain('/assets/page-b.js');
		expect(htmlB).not.toContain('/assets/page-a.js');
	});

	it('uses a fresh foreign-renderer cache for each render execution', async () => {
		const firstRender = vi.fn(async () => ({
			html: '<button>first renderer</button>',
			canAttachAttributes: true,
			integrationName: 'foreign-renderer',
		}));
		const secondRender = vi.fn(async () => ({
			html: '<button>second renderer</button>',
			canAttachAttributes: true,
			integrationName: 'foreign-renderer',
		}));
		const firstRenderer = {
			name: 'foreign-renderer',
			renderComponentWithForeignChildren: firstRender,
		};
		const secondRenderer = {
			name: 'foreign-renderer',
			renderComponentWithForeignChildren: secondRender,
		};
		let activeForeignRenderer = firstRenderer;
		const getRenderer = vi.fn(() => activeForeignRenderer);
		const appConfig = createMockAppConfig({
			integrations: [createMockIntegrationPlugin({ name: 'foreign-renderer', getRenderer })],
		});
		const renderer = new TestIntegrationRenderer({
			appConfig,
			assetResolver: testAssetService,
		});
		const ForeignView = (() => '<button />') as EcoComponent<Record<string, unknown>>;
		ForeignView.config = {
			integration: 'foreign-renderer',
			identity: {
				id: 'foreign-view',
				file: path.resolve('/app/components/foreign-view.tsx'),
				integration: 'foreign-renderer',
			},
		};

		const firstResponse = await renderer.renderExplicitView(ForeignView, {}, { partial: true });
		activeForeignRenderer = secondRenderer;
		const secondResponse = await renderer.renderExplicitView(ForeignView, {}, { partial: true });

		expect(await firstResponse.text()).toBe('<button>first renderer</button>');
		expect(await secondResponse.text()).toBe('<button>second renderer</button>');
		expect(firstRender).toHaveBeenCalledOnce();
		expect(secondRender).toHaveBeenCalledOnce();
		expect(getRenderer).toHaveBeenCalledTimes(2);
	});

	it('bypasses processed dependency reuse for production renders with HMR enabled', async () => {
		const processDependencies = vi.fn(async () => [] as ProcessedAsset[]);
		const assetResolver = { processDependencies } as unknown as AssetResolver;
		const Renderer = createIntegrationRenderer<EcoPagesElement>('hmr-cache-test');
		const renderer = new Renderer({
			appConfig: testAppConfig,
			assetResolver,
		});
		const component = (() => '<div />') as EcoComponent;
		component.config = {
			identity: {
				id: 'hmr-cache',
				file: path.resolve('/app/components/hmr-cache.tsx'),
				integration: 'hmr-cache-test',
			},
			dependencies: { scripts: ['./client.ts'] },
		};
		const build = requireBuildRuntime(testAppConfig);
		build.hmr = { isEnabled: () => true } as IHmrManager;
		vi.stubEnv('NODE_ENV', 'production');

		try {
			await renderer.resolveRouteDependencies({ components: [component] });
			await renderer.resolveRouteDependencies({ components: [component] });

			expect(processDependencies).toHaveBeenCalledTimes(2);
		} finally {
			build.hmr = null;
			vi.unstubAllEnvs();
		}
	});

	it('finishes a partial explicit view while a route render is still in flight', async () => {
		let releaseRoute: (() => void) | undefined;
		const routeGate = new Promise<void>((resolve) => {
			releaseRoute = resolve;
		});
		let routeEntered = false;
		const Page = (() => 'page') as EcoComponent;
		Page.config = {};
		const HtmlTemplate = (() => 'html') as EcoComponent<HtmlTemplateProps>;
		const View = ((props: { content: string }) => `<div>${props.content}</div>`) as EcoComponent<{
			content: string;
		}>;

		const renderer = new (class extends TestIntegrationRenderer {
			override async render() {
				routeEntered = true;
				await routeGate;
				return '<html><body>ok</body></html>';
			}
		})({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		renderer.PageModule = { default: Page };
		renderer.HtmlTemplate = HtmlTemplate;

		const route = renderer.execute({ file: path.resolve('/app/pages/a.tsx'), params: {}, query: {} });
		await vi.waitUntil(() => routeEntered);

		const response = await renderer.renderExplicitView(View, { content: 'Partial' }, { partial: true });
		expect(await response.text()).toBe('<div>Partial</div>');

		releaseRoute?.();
		await route;
	});

	it('keeps each render plan when a nested foreign-child context opens', async () => {
		const Page = (() => 'page') as EcoComponent;
		Page.config = {
			identity: {
				id: 'page',
				file: path.resolve('/app/pages/a.tsx'),
				integration: 'test-renderer',
				defaultPage: true,
			},
		};
		const HtmlTemplate = (() => 'html') as EcoComponent<HtmlTemplateProps>;
		let nestedHasPage = false;

		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		renderer.PageModule = { default: Page };
		renderer.HtmlTemplate = HtmlTemplate;
		renderer.RenderBodyFactory = async () => {
			await runWithComponentRenderContext({ currentIntegration: 'lit' }, async () => {
				nestedHasPage =
					getComponentRenderContext<RouteRenderContextState>()?.renderState?.pageClientPlan?.sourceComponents.some(
						(component) => component === Page,
					) ?? false;
			});
			return '<html><body>ok</body></html>';
		};

		await renderer.execute({ file: path.resolve('/app/pages/a.tsx'), params: {}, query: {} });

		expect(nestedHasPage).toBe(true);
	});

	describe('static Component renders', () => {
		const file = path.resolve('/app/pages/static-and-island.tsx');
		const staticFile = 'components/static.tsx';

		function createRecordingRenderer(hmr: boolean) {
			const appConfig = createMockAppConfig();
			if (hmr) requireBuildRuntime(appConfig).hmr = createEnabledHmrManager();
			const Page = (() => 'page') as EcoComponent;
			Page.config = { identity: { id: 'page', file, integration: 'test-renderer', defaultPage: true } };
			const Static = (() => '<p>static</p>') as EcoComponent;
			Static.config = { identity: { id: 'static', file: staticFile, integration: 'islands' } };
			const renderer = new TestIntegrationRenderer({
				appConfig,
				assetResolver: testAssetService,
				hooks: {
					renderComponent: async (input) => ({
						html: '<b>island</b>',
						canAttachAttributes: true,
						integrationName: 'islands',
						...(input.props.island ? { rootAttributes: { 'data-eco-island': '' } } : {}),
					}),
				},
			});
			renderer.PageModule = { default: Page };
			renderer.HtmlTemplate = (() => 'html') as EcoComponent<HtmlTemplateProps>;
			const renderStatic = (props: Record<string, unknown>) => {
				renderer.RenderBodyFactory = async () => {
					await renderer.renderComponent({ component: Static, props });
					return '<html><body>ok</body></html>';
				};
			};
			return { renderer, Static, renderStatic, renders: requireBuildRuntime(appConfig).staticComponentRenders };
		}

		function staticFilesOf(renders: StaticComponentRenders, routeFile: string): Array<string | undefined> {
			const files: Array<string | undefined> = [];
			renders.rendersStatically(routeFile, ({ integrationName, componentFile }) => {
				if (integrationName === 'islands') files.push(componentFile);
				return false;
			});
			return files;
		}

		it('records the Components a route showed as static HTML, and not an Island Host, by file under rootDir', async () => {
			const { renderer, renderStatic, renders } = createRecordingRenderer(true);

			renderStatic({ island: true });
			await renderer.execute({ file, params: {}, query: {} });
			expect(renders.rendered(file)).toBe(true);
			expect(staticFilesOf(renders, file)).toEqual([]);

			renderStatic({});
			await renderer.execute({ file, params: { slug: 'b' }, query: {} });
			expect(staticFilesOf(renders, file)).toEqual([path.resolve('/app', staticFile)]);
		});

		it('records nothing while HMR does not run', async () => {
			const { renderer, renderStatic, renders } = createRecordingRenderer(false);

			renderStatic({});
			await renderer.execute({ file, params: {}, query: {} });

			expect(renders.rendered(file)).toBe(false);
		});

		it('records a partial explicit view under its file', async () => {
			const { renderer, renders } = createRecordingRenderer(true);
			const View = (() => '<div>fragment</div>') as EcoComponent<Record<string, never>>;
			View.config = {
				identity: { id: 'view', file: 'views/fragment.tsx', integration: 'test-renderer', defaultPage: true },
			};

			await renderer.renderExplicitView(View, {}, { partial: true });

			const viewFile = path.resolve('/app/views/fragment.tsx');
			expect(staticFilesOf(renders, viewFile)).toEqual([viewFile]);
		});

		it('records a partial explicit view of a package this process never compiled under its key, with no file', async () => {
			const { renderer, renders } = createRecordingRenderer(true);
			const View = (() => '<div>fragment</div>') as EcoComponent<Record<string, never>>;
			const viewKey = 'package:ui@1.0.0/src/fragment.tsx';
			View.config = { identity: { id: 'view', file: viewKey, integration: 'test-renderer' } };

			await renderer.renderExplicitView(View, {}, { partial: true });

			expect(renders.rendered(viewKey)).toBe(true);
			expect(staticFilesOf(renders, viewKey)).toEqual([undefined]);
		});
	});

	it('keeps a separate client plan for each finished route render and an explicit view', async () => {
		const seen = new Set<string>();
		const declare = (file: string) => {
			const component = (() => 'page') as EcoComponent<object>;
			component.config = {
				integration: 'test-renderer',
				identity: { id: file, file, integration: 'test-renderer', defaultPage: true },
			};
			return component;
		};
		const pageA = declare(path.resolve('/app/pages/a.tsx'));
		const pageB = declare(path.resolve('/app/pages/b.tsx'));
		const explicitView = declare(path.resolve('/app/views/explicit.tsx'));
		const HtmlTemplate = (() => 'html') as EcoComponent<HtmlTemplateProps>;
		HtmlTemplate.config = {
			integration: 'test-renderer',
			identity: { id: 'html', file: path.resolve('/app/includes/html.ts'), integration: 'test-renderer' },
		};

		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		renderer.HtmlTemplate = HtmlTemplate;
		renderer.RenderBodyFactory = async () => {
			const files = (
				getComponentRenderContext<RouteRenderContextState>()?.renderState?.pageClientPlan?.sourceComponents ??
				[]
			)
				.map((component) => getComponentIdentity(component)?.file)
				.filter((file): file is string => Boolean(file))
				.sort()
				.join(',');
			seen.add(files);
			return '<html><body>ok</body></html>';
		};

		await renderer.execute({
			file: path.resolve('/app/pages/a.tsx'),
			pageModule: { default: pageA },
			params: {},
			query: {},
		});
		await renderer.execute({
			file: path.resolve('/app/pages/b.tsx'),
			pageModule: { default: pageB },
			params: {},
			query: {},
		});
		await renderer.renderExplicitView(explicitView, {}, { file: path.resolve('/app/views/explicit.tsx') });

		expect(seen).toEqual(
			new Set([
				`${path.resolve('/app/includes/html.ts')},${path.resolve('/app/pages/a.tsx')}`,
				`${path.resolve('/app/includes/html.ts')},${path.resolve('/app/pages/b.tsx')}`,
				`${path.resolve('/app/includes/html.ts')},${path.resolve('/app/views/explicit.tsx')}`,
			]),
		);
	});

	it('processes declarative page browser graph dependencies through shared route preparation', async () => {
		const processDependencies = vi.fn(async () => [{ kind: 'script', inline: false, srcUrl: '/page.js' }]);
		const assetProcessingIntegration = { name: 'declarative-renderer' };
		let renderOptions: IntegrationRendererRenderOptions<EcoPagesElement> | undefined;
		const renderer = new (class extends IntegrationRenderer<EcoPagesElement> {
			name = 'declarative-renderer';
			PageModule: EcoPageFile = { default: (() => 'Page') as EcoComponent };

			override async render(
				options: IntegrationRendererRenderOptions<EcoPagesElement>,
			): Promise<RouteRendererBody> {
				renderOptions = options;
				return '<html><body>Page</body></html>';
			}

			protected override async importPageFile(file: string): Promise<EcoPageFile> {
				return declaredPage(this.PageModule, file, this.name);
			}

			protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
				return (() => 'HTML Template') as EcoComponent<HtmlTemplateProps>;
			}

			override async collectPageBrowserGraphContribution(): Promise<PageBrowserGraphContribution> {
				return {
					dependencies: [
						{
							kind: 'script',
							source: 'content',
							content: 'console.log("page");',
							name: 'page',
							attributes: { type: 'module' },
						},
					],
				};
			}
		})({
			appConfig: testAppConfig,
			assetResolver: { processDependencies } as unknown as AssetResolver,
			assetProcessingIntegration,
		});

		await renderer.execute({ file: path.resolve('/app/pages/test.tsx'), params: {}, query: {} });

		expect(renderOptions?.pagePackage).toEqual(
			expect.objectContaining({
				assets: expect.arrayContaining([{ kind: 'script', inline: false, srcUrl: '/page.js' }]),
				pageBrowserGraph: {
					entryAssets: [{ kind: 'script', inline: false, srcUrl: '/page.js' }],
					chunkAssets: [],
				},
			}),
		);
		expect(processDependencies).toHaveBeenCalledWith(
			[
				{
					kind: 'script',
					source: 'content',
					content: 'console.log("page");',
					name: 'page',
					attributes: { type: 'module' },
				},
			],
			assetProcessingIntegration,
		);
	});

	it('resolves resolveDependencies scripts through file-scoped dependency roots', async () => {
		const processDependencies = vi.fn(async () => [{ kind: 'script', inline: false, srcUrl: '/demo.js' }]);
		const assetProcessingIntegration = { name: 'declarative-renderer' };
		let renderOptions: IntegrationRendererRenderOptions<EcoPagesElement> | undefined;
		const Page = (() => 'Page') as EcoPageComponent<any>;
		Page.resolveDependencies = async () => ({
			scripts: ['./demo.client.ts'],
		});
		const renderer = new (class extends IntegrationRenderer<EcoPagesElement> {
			name = 'declarative-renderer';
			PageModule: EcoPageFile = { default: Page };

			override async render(
				options: IntegrationRendererRenderOptions<EcoPagesElement>,
			): Promise<RouteRendererBody> {
				renderOptions = options;
				return '<html><body>Page</body></html>';
			}

			protected override async importPageFile(file: string): Promise<EcoPageFile> {
				return declaredPage(this.PageModule, file, this.name);
			}

			protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
				return (() => 'HTML Template') as EcoComponent<HtmlTemplateProps>;
			}
		})({
			appConfig: testAppConfig,
			assetResolver: { processDependencies } as unknown as AssetResolver,
			assetProcessingIntegration,
		});

		await renderer.execute({ file: path.resolve('/app/pages/demo.tsx'), params: {}, query: {} });

		expect(renderOptions?.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
			{ kind: 'script', inline: false, srcUrl: '/demo.js' },
		]);
		expect(processDependencies).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({
					kind: 'script',
					source: 'file',
					sourceKey: 'pages/demo.client.ts',
				}),
			]),
			assetProcessingIntegration,
		);
	});

	it('resolves resolveDependencies ownerFile relative to the declaring file', async () => {
		const processDependencies = vi.fn(async () => [{ kind: 'script', inline: false, srcUrl: '/demo.js' }]);
		const assetProcessingIntegration = { name: 'declarative-renderer' };
		let renderOptions: IntegrationRendererRenderOptions<EcoPagesElement> | undefined;
		const Page = (() => 'Page') as EcoPageComponent<any>;
		Page.resolveDependencies = async () => ({
			scripts: ['./demo.client.ts'],
			ownerFile: path.resolve('/app/content/docs/demo.mdx'),
		});
		const renderer = new (class extends IntegrationRenderer<EcoPagesElement> {
			name = 'declarative-renderer';
			PageModule: EcoPageFile = { default: Page };

			override async render(
				options: IntegrationRendererRenderOptions<EcoPagesElement>,
			): Promise<RouteRendererBody> {
				renderOptions = options;
				return '<html><body>Page</body></html>';
			}

			protected override async importPageFile(file: string): Promise<EcoPageFile> {
				return declaredPage(this.PageModule, file, this.name);
			}

			protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
				return (() => 'HTML Template') as EcoComponent<HtmlTemplateProps>;
			}
		})({
			appConfig: testAppConfig,
			assetResolver: { processDependencies } as unknown as AssetResolver,
			assetProcessingIntegration,
		});

		await renderer.execute({
			file: path.resolve('/app/pages/docs/[...slug]/index.tsx'),
			params: {},
			query: {},
		});

		expect(renderOptions?.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
			{ kind: 'script', inline: false, srcUrl: '/demo.js' },
		]);
		expect(processDependencies).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({
					kind: 'script',
					source: 'file',
					sourceKey: 'content/docs/demo.client.ts',
				}),
			]),
			assetProcessingIntegration,
		);
	});

	it('resolves resolveDependencies scripts through file-scoped dependency roots', async () => {
		const assetProcessingIntegration = { name: 'declarative-renderer' };
		const processDependencies = vi.fn(async (dependencies: Array<{ content?: string; name?: string }>) =>
			dependencies.map((dependency) => ({
				kind: 'script' as const,
				inline: true,
				content: dependency.content ?? dependency.name ?? 'module',
			})),
		);
		const appConfig = createMockAppConfig();
		let renderOptions: IntegrationRendererRenderOptions<EcoPagesElement> | undefined;
		const Page = (() => 'Page') as EcoPageComponent<any>;
		Page.resolveDependencies = async () => ({
			scripts: ['./table.script.ts'],
		});
		const renderer = new (class extends IntegrationRenderer<EcoPagesElement> {
			name = 'declarative-renderer';
			PageModule: EcoPageFile = { default: Page };

			override async render(
				options: IntegrationRendererRenderOptions<EcoPagesElement>,
			): Promise<RouteRendererBody> {
				renderOptions = options;
				return '<html><body>Page</body></html>';
			}

			protected override async importPageFile(file: string): Promise<EcoPageFile> {
				return declaredPage(this.PageModule, file, this.name);
			}

			protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
				return (() => 'HTML Template') as EcoComponent<HtmlTemplateProps>;
			}
		})({
			appConfig,
			assetResolver: { processDependencies } as unknown as AssetResolver,
			assetProcessingIntegration,
		});

		await renderer.execute({ file: path.resolve('/app/pages/demo.tsx'), params: {}, query: {} });

		expect(processDependencies).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({
					kind: 'script',
					source: 'file',
					sourceKey: 'pages/table.script.ts',
				}),
			]),
			assetProcessingIntegration,
		);
		expect(renderOptions?.pagePackage?.pageBrowserGraph?.entryAssets).toEqual([
			{ kind: 'script', inline: true, content: 'module' },
		]);
	});

	it('responds with exactly the assets of the prepared page package', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const processDependencies = vi.fn(async (dependencies: AssetDefinition[]) =>
			dependencies.flatMap((dependency): ProcessedAsset[] => {
				if (dependency.source !== 'file') return [];
				const srcUrl = `/assets/${fileAssetName(dependency).split('/').at(-1)}`;
				return dependency.kind === 'stylesheet'
					? [
							{
								kind: 'stylesheet',
								inline: false,
								srcUrl,
								position: 'head',
								attributes: { rel: 'stylesheet' },
							},
						]
					: [{ kind: 'script', inline: false, srcUrl, position: 'head' }];
			}),
		);
		const integration = 'prepared-package-renderer';
		const foreignIntegration = 'prepared-package-foreign';
		const Card = eco.component({
			integration,
			identity: { id: 'card', file: path.resolve('/app/components/card.ts'), integration },
			dependencies: { stylesheets: ['./card.css'] },
			render: () => '<article>card</article>',
		});
		const Widget = eco.component({
			integration: foreignIntegration,
			identity: {
				id: 'widget',
				file: path.resolve('/app/components/widget.ts'),
				integration: foreignIntegration,
			},
			dependencies: { stylesheets: ['./widget.css'], scripts: ['./widget.script.ts'] },
			render: () => '<aside>widget</aside>',
		});
		const UndeclaredBadge = eco.component({
			integration: foreignIntegration,
			identity: { id: 'badge', file: path.resolve('/app/components/badge.ts'), integration: foreignIntegration },
			dependencies: { stylesheets: ['./badge.css'], scripts: ['./badge.script.ts'] },
			render: () => '<small>badge</small>',
		});
		const Layout = eco.layout({
			integration,
			identity: { id: 'layout', file: path.resolve('/app/layouts/base.ts'), integration },
			dependencies: { stylesheets: ['./base.css'] },
			render: ({ children }) => `<div class="layout">${String(children ?? '')}</div>`,
		});
		const Page = eco.page({
			integration,
			identity: { id: 'page', file: path.resolve('/app/pages/index.ts'), integration, defaultPage: true },
			layout: Layout,
			dependencies: { stylesheets: ['./index.css'], components: [Card, Widget] },
			render: () => `<main>${String(Card({}))}${String(Widget({}))}${String(UndeclaredBadge({}))}</main>`,
		});
		const HtmlTemplate = eco.html({
			integration,
			identity: { id: 'html', file: path.resolve('/app/html.ts'), integration },
			render: ({ children }) => `<html><head></head><body>${String(children ?? '')}</body></html>`,
		});
		const assetResolver = {
			processDependencies,
			processDependenciesInDeclarationOrder: processDependencies,
		} as unknown as AssetResolver;
		const ForeignRenderer = createIntegrationRenderer(foreignIntegration, {});
		const appConfig = createMockAppConfig({
			integrations: [
				createMockIntegrationPlugin({
					name: foreignIntegration,
					getRenderer: () => new ForeignRenderer({ appConfig, assetResolver }),
				}),
			],
		});
		let preparedPagePackage: IntegrationRendererRenderOptions['pagePackage'];
		const renderer = new (class extends IntegrationRenderer<EcoPagesElement> {
			name = integration;

			override async render(options: IntegrationRendererRenderOptions<EcoPagesElement>) {
				preparedPagePackage = options.pagePackage;
				return await super.render(options);
			}

			protected override async importPageFile(): Promise<EcoPageFile> {
				return { default: Page };
			}

			protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
				return HtmlTemplate as EcoComponent<HtmlTemplateProps>;
			}
		})({ appConfig, assetResolver });

		const result = await renderer.execute({ file: path.resolve('/app/pages/index.ts'), params: {}, query: {} });
		const html = await new Response(result.body as BodyInit).text();
		const emittedUrls = [...html.matchAll(/<(?:link|script) [^>]*(?:href|src)="([^"]+)"/g)]
			.map((match) => match[1])
			.sort();

		expect(html).toContain('<article>card</article>');
		expect(html).toMatch(/<aside [^>]*data-eco-island-integration="prepared-package-foreign">widget<\/aside>/);
		expect(html).toMatch(/<small [^>]*data-eco-island-integration="prepared-package-foreign">badge<\/small>/);
		expect(emittedUrls).toEqual([
			'/assets/base.css',
			'/assets/card.css',
			'/assets/index.css',
			'/assets/widget.css',
			'/assets/widget.script.ts',
		]);
		expect(emittedUrls).toEqual(preparedPagePackage?.assets.map((asset) => asset.srcUrl).sort());
	});

	it('should extract cache strategy from page component (static property)', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});

		const PageIdx = (() => 'Page Content') as EcoPageComponent<any>;
		PageIdx.cache = { revalidate: 60 };

		renderer.PageModule = {
			default: PageIdx,
		};
		renderer.HtmlTemplate = (() => 'HTML Template') as EcoComponent<HtmlTemplateProps>;

		const result = await renderer.execute({
			file: path.resolve('/app/pages/cached-page.ts'),
			params: {},
			query: {},
		});

		expect(result.cacheStrategy).toEqual({ revalidate: 60 });
	});

	it('should return undefined cache strategy if not present', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});

		const PageIdx = (() => 'Page Content') as EcoPageComponent<any>;

		renderer.PageModule = {
			default: PageIdx,
		};
		renderer.HtmlTemplate = (() => 'HTML Template') as EcoComponent<HtmlTemplateProps>;

		const result = await renderer.execute({
			file: path.resolve('/app/pages/simple-page.ts'),
			params: {},
			query: {},
		});

		expect(result.cacheStrategy).toBeUndefined();
	});

	it('should resolve props and metadata correctly', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});

		const PageIdx = (({ title }: { title: string }) => `<main>${title}</main>`) as EcoPageComponent<any>;
		PageIdx.props = async () => ({ title: 'Dynamic Title' });
		PageIdx.metadata = async ({ props }: { props: Record<string, unknown> }) => ({
			title: props.title as string,
			description: 'Dynamic Description',
		});

		renderer.PageModule = {
			default: PageIdx,
		};
		renderer.HtmlTemplate = (async ({ children, metadata }) =>
			`<html><head><title>${metadata.title}</title></head><body>${children}</body></html>`) as EcoComponent<HtmlTemplateProps>;
		renderer.UseDocumentShellRender = true;

		const result = await renderer.execute({
			file: path.resolve('/app/pages/props-page.ts'),
			params: {},
			query: {},
		});
		const html = await new Response(result.body as BodyInit).text();

		expect(html).toContain('<title>Dynamic Title</title>');
		expect(html).toContain('<main>Dynamic Title</main>');
	});

	it('keeps request locals off a static page and its layouts', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		renderer.UseDocumentShellRender = true;

		const PageIdx = ((props: Record<string, unknown>) =>
			`<p data-page-locals="${'locals' in props ? 'present' : 'absent'}">Page</p>`) as EcoPageComponent<
			Record<string, unknown>
		>;
		const Layout = ((props: { children?: unknown }) =>
			`<main data-layout-locals="${'locals' in props ? 'present' : 'absent'}">${String(props.children ?? '')}</main>`) as EcoComponent<{
			children?: unknown;
		}>;
		PageIdx.config = { layouts: [Layout] };

		renderer.PageModule = {
			default: PageIdx,
		};
		renderer.HtmlTemplate = (({ children }) =>
			`<html><body>${String(children ?? '')}</body></html>`) as EcoComponent<HtmlTemplateProps>;

		const result = await renderer.execute({
			file: path.resolve('/app/pages/static-page.ts'),
			params: {},
			query: {},
		});
		const html = await new Response(result.body as BodyInit).text();

		expect(html).toContain('<main data-layout-locals="absent"><p data-page-locals="absent">Page</p></main>');
	});

	it('gives a dynamic page its locals only through what props returned, and a layout only through its factory', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		renderer.UseDocumentShellRender = true;

		const PageIdx = ((props: Record<string, unknown>) =>
			`<p data-page-user="${String(props.user ?? 'missing')}" data-page-locals="${'locals' in props ? 'present' : 'absent'}">Page</p>`) as DynamicEcoPageComponent<
			Record<string, unknown>
		>;
		const Layout = ((props: { children?: unknown; user?: string }) =>
			`<main data-layout-locals="${'locals' in props ? 'present' : 'absent'}" data-layout-user="${props.user ?? 'missing'}">${String(props.children ?? '')}</main>`) as EcoComponent<{
			children?: unknown;
			user?: string;
		}>;
		PageIdx.cache = 'dynamic';
		const readUserId = (locals: object): string | undefined => {
			const session: unknown = Reflect.get(locals, 'session');
			return typeof session === 'object' && session !== null && 'userId' in session
				? String(session.userId)
				: undefined;
		};
		PageIdx.props = ({ locals }) => ({ user: readUserId(locals) });
		PageIdx.config = {
			layouts: [Layout],
			layoutEntries: [{ component: Layout, props: ({ locals }) => ({ user: readUserId(locals) }) }],
		};

		renderer.PageModule = {
			default: PageIdx,
		};
		renderer.HtmlTemplate = (({ children }) =>
			`<html><body>${String(children ?? '')}</body></html>`) as EcoComponent<HtmlTemplateProps>;

		const result = await renderer.execute({
			file: path.resolve('/app/pages/dynamic-page.ts'),
			params: {},
			query: {},
			request: new Request('http://localhost/dynamic-page'),
			locals: { session: { userId: 'u-1' } },
		});
		const html = await new Response(result.body as BodyInit).text();

		expect(html).toContain(
			'<main data-layout-locals="absent" data-layout-user="u-1"><p data-page-user="u-1" data-page-locals="absent">Page</p></main>',
		);
	});

	describe('renderExplicitView', () => {
		it('should render a view with default status 200', async () => {
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});
			renderer.HtmlTemplate = (() => 'html') as EcoComponent<HtmlTemplateProps>;
			renderer.HtmlTemplate.config = {
				identity: { id: 'html', file: path.resolve('/app/includes/html.ts'), integration: 'test-renderer' },
			};

			const View = ((props: { title: string }) => `<h1>${props.title}</h1>`) as EcoComponent<{
				title: string;
			}>;

			const response = await renderer.renderExplicitView(View, { title: 'Hello' }, {});

			expect(response.status).toBe(200);
			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
		});

		it('should render a partial view without layout', async () => {
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});

			const View = ((props: { content: string }) => `<div>${props.content}</div>`) as EcoComponent<{
				content: string;
			}>;

			const response = await renderer.renderExplicitView(View, { content: 'Partial' }, { partial: true });

			const body = await response.text();
			expect(body).toBe('<div>Partial</div>');
			expect(body).not.toContain('<!DOCTYPE html>');
		});

		it('should apply custom status code', async () => {
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});

			renderer.HtmlTemplate = (() => 'html') as EcoComponent<HtmlTemplateProps>;
			renderer.HtmlTemplate.config = {
				identity: { id: 'html', file: path.resolve('/app/includes/html.ts'), integration: 'test-renderer' },
			};
			const View = (() => '<p>Not Found</p>') as EcoComponent<object>;

			const response = await renderer.renderExplicitView(View, {}, { status: 404 });

			expect(response.status).toBe(404);
		});

		it('should apply custom headers', async () => {
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});

			renderer.HtmlTemplate = (() => 'html') as EcoComponent<HtmlTemplateProps>;
			renderer.HtmlTemplate.config = {
				identity: { id: 'html', file: path.resolve('/app/includes/html.ts'), integration: 'test-renderer' },
			};
			const View = (() => '<p>Cached</p>') as EcoComponent<object>;

			const response = await renderer.renderExplicitView(
				View,
				{},
				{
					headers: {
						'Cache-Control': 'max-age=3600',
						'X-Custom-Header': 'test-value',
					},
				},
			);

			expect(response.headers.get('Cache-Control')).toBe('max-age=3600');
			expect(response.headers.get('X-Custom-Header')).toBe('test-value');
		});
	});

	describe('renderComponent', () => {
		it('should render a component with structured output', async () => {
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});

			const View = ((props: { title: string }) => `<h1>${props.title}</h1>`) as EcoComponent<{ title: string }>;

			const result = await renderer.renderComponent({
				component: View,
				props: { title: 'Hello Component' },
			});

			expect(result.integrationName).toBe('test-renderer');
			expect(result.canAttachAttributes).toBe(true);
			expect(result.html).toContain('<h1>Hello Component</h1>');
		});
	});

	describe('execute component-level artifacts', () => {
		it('should handle stream-like render bodies without re-consuming disturbed responses', async () => {
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});

			renderer.RenderedBody = new Response('<html><body><main>Stream Body</main></body></html>').body as BodyInit;
			renderer.PageModule = {
				default: (() => '<main>Stream Body</main>') as unknown as EcoPageComponent<any>,
			};
			renderer.HtmlTemplate = (() =>
				'<html><body><main>Stream Body</main></body></html>') as EcoComponent<HtmlTemplateProps>;

			const result = await renderer.execute({
				file: path.resolve('/app/pages/index.ts'),
				params: {},
				query: {},
			});

			const body = await new Response(result.body as BodyInit).text();
			expect(body).toContain('<main>Stream Body</main>');
		});

		it('should apply document attributes during route finalization', async () => {
			class DocumentAttributeRenderer extends TestIntegrationRenderer {
				protected override getDocumentAttributes(): Record<string, string> | undefined {
					return { 'data-eco-document-owner': 'react-router' };
				}
			}

			const renderer = new DocumentAttributeRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});

			renderer.RenderedBody = '<html><body><main>Test Page</main></body></html>';
			renderer.PageModule = {
				default: (() => '<main>Test Page</main>') as unknown as EcoPageComponent<any>,
			};
			renderer.HtmlTemplate = (() =>
				'<html><body><main>Test Page</main></body></html>') as EcoComponent<HtmlTemplateProps>;

			const result = await renderer.execute({
				file: path.resolve('/app/pages/index.ts'),
				params: {},
				query: {},
			});

			const body = await new Response(result.body as BodyInit).text();
			expect(body).toContain('<html data-eco-document-owner="react-router"><body>');
			expect(body).toContain('<main>Test Page</main>');
		});

		it('should not force render nested dependency components without resolved props context', async () => {
			const explicitRenderer = {
				renderComponent: vi.fn(async (_input: ComponentRenderInput) => ({
					html: '<aside>Nested</aside>',
					canAttachAttributes: true,
					integrationName: 'explicit-renderer',
				})),
				renderComponentWithForeignChildren: vi.fn(async (input: ComponentRenderInput) =>
					explicitRenderer.renderComponent(input),
				),
			};

			const appConfig = createMockAppConfig({
				integrations: [
					createMockIntegrationPlugin({
						name: 'explicit-renderer',
						getRenderer: () => explicitRenderer,
					}),
				],
			});

			const renderer = new TestIntegrationRenderer({
				appConfig,
				assetResolver: testAssetService,
			});

			renderer.RenderedBody = '<html><body><main>Test Page</main></body></html>';
			renderer.MockComponentRenderResult = {
				html: '<main>Test Page</main>',
				canAttachAttributes: true,
				integrationName: 'test-renderer',
				rootAttributes: { 'data-eco-component-id': 'eco-page-root' },
			};

			const NestedComponent = (() => '<aside>Nested</aside>') as EcoComponent<Record<string, unknown>>;
			NestedComponent.config = {
				integration: 'explicit-renderer',
				identity: {
					id: 'nested-component',
					file: path.resolve('/app/components/nested-component.ts'),
					integration: 'test-renderer',
				},
			};

			const Page = (() => '<main>Test Page</main>') as unknown as EcoPageComponent<any>;
			Page.config = {
				dependencies: {
					components: [NestedComponent],
				},
			};

			renderer.PageModule = {
				default: Page,
			};
			renderer.HtmlTemplate = (() =>
				'<html><body><main>Test Page</main></body></html>') as EcoComponent<HtmlTemplateProps>;

			const result = await renderer.execute({
				file: path.resolve('/app/pages/index.ts'),
				params: {},
				query: {},
			});

			expect(explicitRenderer.renderComponent).toHaveBeenCalledTimes(0);

			const body = await new Response(result.body as BodyInit).text();
			expect(body).toContain('<main>Test Page</main>');
			expect(body).not.toContain('/assets/nested-explicit.js');
		});

		it('skips foreign-child wrapping for pure same-integration component trees', async () => {
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});

			const Child = (() => '<span>Child</span>') as EcoComponent<Record<string, unknown>>;
			Child.config = {
				integration: 'test-renderer',
				identity: {
					id: 'child-component',
					file: path.resolve('/app/components/child-component.ts'),
					integration: 'test-renderer',
				},
			};

			const Root = (() => '<section>Root</section>') as EcoComponent<Record<string, unknown>>;
			Root.config = {
				integration: 'test-renderer',
				identity: {
					id: 'root-component',
					file: path.resolve('/app/pages/index.tsx'),
					integration: 'test-renderer',
					defaultPage: true,
				},
				dependencies: { components: [Child] },
			};

			renderer.UseDocumentShellRender = true;
			renderer.PageModule = { default: Root as EcoPageComponent<Record<string, unknown>> };
			renderer.HtmlTemplate = (() => '<html><body></body></html>') as EcoComponent<HtmlTemplateProps>;

			await renderer.execute({ file: path.resolve('/app/pages/index.tsx'), params: {}, query: {} });

			expect(renderer.ForeignChildRuntimeCreationCount).toBe(0);
		});

		it('wraps nested cross-integration component trees for foreign children', async () => {
			const appConfig = createMockAppConfig({
				integrations: [createMockIntegrationPlugin({ name: 'react' })],
			});
			const renderer = new TestIntegrationRenderer({
				appConfig,
				assetResolver: testAssetService,
			});

			const ForeignChild = (() => '<span>Child</span>') as EcoComponent<Record<string, unknown>>;
			ForeignChild.config = {
				integration: 'react',
				identity: {
					id: 'foreign-child-component',
					file: path.resolve('/app/components/foreign-child-component.tsx'),
					integration: 'react',
				},
			};

			const Root = (() => '<section>Root</section>') as EcoComponent<Record<string, unknown>>;
			Root.config = {
				integration: 'test-renderer',
				identity: {
					id: 'root-component',
					file: path.resolve('/app/pages/index.tsx'),
					integration: 'test-renderer',
					defaultPage: true,
				},
				dependencies: { components: [ForeignChild] },
			};

			renderer.UseDocumentShellRender = true;
			renderer.PageModule = { default: Root as EcoPageComponent<Record<string, unknown>> };
			renderer.HtmlTemplate = (() => '<html><body></body></html>') as EcoComponent<HtmlTemplateProps>;

			await renderer.execute({ file: path.resolve('/app/pages/index.tsx'), params: {}, query: {} });

			expect(renderer.ForeignChildRuntimeCreationCount).toBe(1);
		});

		it('should not reuse the page owner plan for a leaf of the renderer asking', async () => {
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});

			const Leaf = (() => '<span>Leaf</span>') as EcoComponent<Record<string, unknown>>;
			Leaf.config = {
				integration: 'test-renderer',
				identity: { id: 'leaf', file: path.resolve('/app/components/leaf.tsx'), integration: 'test-renderer' },
			};
			const Page = (() => '<main>Page</main>') as EcoComponent<Record<string, unknown>>;
			Page.config = {
				integration: 'page-owner',
				identity: {
					id: 'page',
					file: path.resolve('/app/pages/index.tsx'),
					integration: 'page-owner',
					defaultPage: true,
				},
				dependencies: { components: [Leaf] },
			};
			const ownerPlan = collectPageClientPlan([{ component: Page }], 'page-owner');

			const hasForeignDescendants = await runWithComponentRenderContext(
				{ currentIntegration: 'test-renderer', renderState: { pageClientPlan: ownerPlan } },
				async () => renderer.renderComponentWithForeignChildren({ component: Leaf, props: {} }),
			);

			expect(renderer.ForeignChildRuntimeCreationCount).toBe(0);
			expect(hasForeignDescendants.value.html).toContain('Leaf');
		});
	});

	it('stamps lazy trigger attributes onto serialized island HTML', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		const component = (() =>
			'<!--lit-part SJL2YkzXbQY=--><div class="discovery-counter-host">x</div>') as EcoComponent;
		component.config = {
			integration: 'test-renderer',
			identity: {
				id: 'discovery-counter',
				file: path.resolve('/app/discovery-counter.tsx'),
				integration: 'test-renderer',
			},
		};
		setResolvedLazyTriggers(component.config, [
			{ triggerId: 'eco-trigger-1', rules: [{ 'on:visible': { scripts: ['/assets/lazy.js'] } }] },
		]);

		const result = await renderer.renderComponentWithForeignChildren({ component, props: {} });

		expect(result.html).toMatch(
			/<div\b(?=[^>]*data-eco-trigger="eco-trigger-1")(?=[^>]*class="discovery-counter-host")[^>]*>/,
		);
	});

	it.each([
		{ owner: 'does not hydrate', ownAssets: undefined },
		{
			owner: 'hydrates too',
			ownAssets: [{ kind: 'script', srcUrl: '/assets/own-island.js' }] as ProcessedAsset[],
		},
	])('links the islands of another Integration on a Page whose Integration $owner', async ({ ownAssets }) => {
		const hydrationAsset = {
			kind: 'script',
			srcUrl: '/assets/react-island-hydration.js',
			attributes: { 'data-eco-script-id': 'react-island' },
		} as ProcessedAsset;
		const contributor = new (class extends TestIntegrationRenderer {
			override name = 'react';
		})({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
			hooks: {
				buildIslandClientAssets: async () => ({ processedAssets: [hydrationAsset] }),
			},
		});
		const host = new (class extends TestIntegrationRenderer {
			override name = 'custom';
		})({
			appConfig: createMockAppConfig({
				integrations: [
					createMockIntegrationPlugin({
						name: 'react',
						plugins: [],
						getRenderer: () => contributor,
					}),
				],
			}),
			assetResolver: testAssetService,
			hooks: ownAssets && {
				buildIslandClientAssets: async () => ({ processedAssets: ownAssets }),
			},
		});
		const island = eco.component({
			integration: 'react',
			identity: { id: 'react-counter', file: path.resolve('/app/react-counter.tsx'), integration: 'react' },
			render: () => '<button>Counter</button>',
		});
		const Page = eco.component({
			integration: 'custom',
			dependencies: { components: [island] },
			render: () => `<main>${String(island({}))}</main>`,
		});
		host.PageModule = { default: Page };
		host.UseDocumentShellRender = true;
		host.HtmlTemplate = (({ children }) =>
			`<html><head></head><body>${String(children ?? '')}</body></html>`) as EcoComponent<HtmlTemplateProps>;

		const result = await host.execute({ file: path.resolve('/app/pages/index.tsx'), params: {}, query: {} });
		const html = await new Response(result.body as BodyInit).text();

		expect(html).toContain('<button>Counter</button>');
		expect(html).toContain('/assets/react-island-hydration.js');
		for (const { srcUrl } of ownAssets ?? []) expect(html).toContain(srcUrl);
	});

	describe('components missing from the prepared graph', () => {
		const undeclaredFile = path.resolve('/app/lib/render-only-card.ts');

		afterEach(() => {
			vi.unstubAllEnvs();
		});

		const createComponent = (file: string, dependencies?: EcoComponentDependencies) => {
			const component = (() => `<p>${file}</p>`) as EcoComponent<object>;
			component.config = {
				integration: 'test-renderer',
				identity: { id: file, file, integration: 'test-renderer', defaultPage: true },
				dependencies,
			};
			return component;
		};

		const createRoute = (options: { listed: boolean; withDependencies?: boolean }) => {
			const rendered = createComponent(
				undeclaredFile,
				options.withDependencies === false ? undefined : { stylesheets: ['./card.css'] },
			);
			const Page = createComponent(path.resolve('/app/pages/render-only.tsx'), {
				components: options.listed ? [rendered] : [],
			});
			const renderer = new TestIntegrationRenderer({
				appConfig: testAppConfig,
				assetResolver: testAssetService,
			});
			renderer.HtmlTemplate = createComponent(
				path.resolve('/app/includes/html.ts'),
			) as EcoComponent<HtmlTemplateProps>;
			renderer.RenderBodyFactory = async () => {
				await renderer.renderComponentWithForeignChildren({ component: rendered, props: {} });
				return '<html><body>ok</body></html>';
			};
			return async () => {
				const result = await renderer.execute({
					file: path.resolve('/app/pages/render-only.tsx'),
					pageModule: { default: Page },
					params: {},
					query: {},
				});
				return new Response(result.body as BodyInit).text();
			};
		};

		it('fails a development render and names the component file', async () => {
			vi.stubEnv('NODE_ENV', 'development');

			await expect(createRoute({ listed: false })()).rejects.toThrow(undeclaredFile);
		});

		it('renders a component listed in its parent dependencies.components', async () => {
			vi.stubEnv('NODE_ENV', 'development');

			await expect(createRoute({ listed: true })()).resolves.toContain('<body>ok</body>');
		});

		it('does not check a production render', async () => {
			vi.stubEnv('NODE_ENV', 'production');

			await expect(createRoute({ listed: false })()).resolves.toContain('<body>ok</body>');
		});

		it('does not check a component without a dependencies config', async () => {
			vi.stubEnv('NODE_ENV', 'development');

			await expect(createRoute({ listed: false, withDependencies: false })()).resolves.toContain(
				'<body>ok</body>',
			);
		});

		const renderPartial = async (options: { listed: boolean }) => {
			const rendered = createComponent(undeclaredFile, { stylesheets: ['./card.css'] });
			const View = createComponent(path.resolve('/app/pages/render-only-view.ts'), {
				components: options.listed ? [rendered] : [],
			});
			const renderer = new (class extends TestIntegrationRenderer {
				override async renderComponent(input: ComponentRenderInput) {
					if (input.component === View) {
						await this.renderComponentWithForeignChildren({ component: rendered, props: {} });
					}
					return super.renderComponent(input);
				}
			})({ appConfig: testAppConfig, assetResolver: testAssetService });

			return (await renderer.renderExplicitView(View, {}, { partial: true })).text();
		};

		it('fails a partial that reaches a component its graph did not collect, as a Page render does', async () => {
			vi.stubEnv('NODE_ENV', 'development');

			await expect(renderPartial({ listed: false })).rejects.toThrow(
				`Component "${undeclaredFile}" was rendered but route preparation did not collect it`,
			);
		});

		it('renders a partial whose graph collected every component it reaches', async () => {
			vi.stubEnv('NODE_ENV', 'development');

			await expect(renderPartial({ listed: true })).resolves.toContain('render-only-view.ts</p>');
		});
	});

	it('names the missing Html template instead of asking to run ecopages build', async () => {
		const appConfig = createMockAppConfig({
			rootDir: '/missing-html-app',
			distDir: 'dist',
			templatesExt: ['.tsx'],
			absolutePaths: {
				pagesDir: '/missing-html-app/src/pages',
				htmlTemplatePath: '/missing-html-app/src/includes/html.tsx',
			},
		} as Partial<EcoPagesAppConfig>);
		const renderer = new TestIntegrationRenderer({ appConfig, assetResolver: testAssetService });
		const getHtmlTemplate = (IntegrationRenderer.prototype as unknown as { getHtmlTemplate(): Promise<unknown> })
			.getHtmlTemplate;

		const error = await getHtmlTemplate.call(renderer).then(
			() => undefined,
			(caught: unknown) => caught as Error,
		);

		expect(error?.message).toContain('Missing Html template');
		expect(error?.message).toContain('src/includes/html.<ext>');
		expect(error?.message).not.toContain('ecopages build');
	});

	it.each([
		{ templatesExt: ['.mdx', '.tsx', '.html'], suggested: 'Add src/includes/html.tsx' },
		{ templatesExt: ['.mdx', '.html'], suggested: 'Add src/includes/html.mdx that writes the <html> element' },
		{ templatesExt: ['.mdx', '.html'], suggested: 'no export default' },
		{ templatesExt: ['.md', '.html'], suggested: 'Add src/includes/html.html' },
	])('suggests a template that renders Pages for $templatesExt', async ({ templatesExt, suggested }) => {
		const appConfig = createMockAppConfig({
			rootDir: '/missing-html-app',
			distDir: 'dist',
			templatesExt,
			absolutePaths: {
				pagesDir: '/missing-html-app/src/pages',
				htmlTemplatePath: '/missing-html-app/src/includes/html.mdx',
			},
		} as Partial<EcoPagesAppConfig>);
		const renderer = new TestIntegrationRenderer({ appConfig, assetResolver: testAssetService });
		const getHtmlTemplate = (IntegrationRenderer.prototype as unknown as { getHtmlTemplate(): Promise<unknown> })
			.getHtmlTemplate;

		await expect(getHtmlTemplate.call(renderer)).rejects.toThrow(suggested);
	});

	describe('ssr script preloading', () => {
		const scriptHost = (id: string, integration: string) =>
			eco.component({
				integration,
				identity: { id, file: path.resolve(`/app/components/${id}.tsx`), integration },
				dependencies: { scripts: [{ src: './counter.script.ts', ssr: true }] },
				render: () => '',
			}) as EcoComponent;

		const script = 'components/counter.script.ts';

		/** The Integrations whose preloader evaluated the script. */
		const preloadedBy = (appConfig: EcoPagesAppConfig) =>
			[...requireAppRuntime(appConfig).customElementSsrPreloadScopes]
				.filter(([, state]) => state.preloadedScripts.has(script) || state.preloadFailedScripts.has(script))
				.map(([scope]) => scope);

		function createPreloadingApp(pageOwner: string) {
			const importModule = vi.fn(async () => undefined);
			const declarations = {
				kitajs: undefined,
				lit: 'own-and-foreign',
				'ecopages-jsx': 'own',
			} as const;
			const renderers = new Map<string, IntegrationRenderer<EcoPagesElement>>();
			const integrations = Object.entries(declarations).map(([name, ssrScriptPreload]) =>
				createMockIntegrationPlugin({
					name,
					ssrScriptPreload,
					getRenderer: () => renderers.get(name),
				}),
			);
			const appConfig = createMockAppConfig({ integrations });
			requireAppRuntime(appConfig).moduleLoader = {
				importModule,
				importSourceModule: importModule,
			} as AppModuleLoaderContract;
			const createPreloadingRenderer = (name: 'lit' | 'ecopages-jsx') =>
				new (class extends createIntegrationRenderer(name, ({ createSsrScriptPreloader }) => {
					createSsrScriptPreloader({
						cacheScope: name,
						integrationName: name,
					});
					return { renderCustomElements: (html: string) => `${html}[${name}]` };
				}) {
					protected override async renderRouteDocument() {
						return '<doc>';
					}
				})({ appConfig, assetResolver: testAssetService });
			renderers.set('lit', createPreloadingRenderer('lit'));
			renderers.set('ecopages-jsx', createPreloadingRenderer('ecopages-jsx'));
			const Page = Object.assign(() => '', {
				config: {
					dependencies: {
						components: [scriptHost('kita-counter', 'kitajs'), scriptHost('ejsx-counter', 'ecopages-jsx')],
					},
				},
			}) as unknown as EcoComponent;

			return { importModule, renderer: renderers.get(pageOwner)!, Page, appConfig };
		}

		const render = (renderer: IntegrationRenderer<EcoPagesElement>, Page: EcoComponent) =>
			renderer.render({
				file: path.resolve('/app/pages/index.tsx'),
				params: {},
				query: {},
				props: {},
				metadata: { title: 'Page', description: 'Page' },
				HtmlTemplate: (() => '') as unknown as EcoComponent<HtmlTemplateProps>,
				Page,
				resolvedDependencies: [],
			} as IntegrationRendererRenderOptions);

		it('evaluates a script declared on a Kita and an Ecopages JSX Component once, by the Ecopages JSX preloader', async () => {
			const { importModule, renderer, Page, appConfig } = createPreloadingApp('lit');

			await render(renderer, Page);

			expect(importModule).toHaveBeenCalledExactlyOnceWith(script);
			expect(preloadedBy(appConfig)).toEqual(['ecopages-jsx']);
		});

		it('evaluates the ssr scripts of the Components a partial view declares', async () => {
			const { importModule, renderer, appConfig } = createPreloadingApp('lit');
			const view = eco.component({
				integration: 'lit',
				identity: { id: 'view', file: path.resolve('/app/components/view.tsx'), integration: 'lit' },
				dependencies: { components: [scriptHost('ejsx-counter', 'ecopages-jsx')] },
				render: () => '<div></div>',
			}) as EcoComponent<object>;

			await renderer.renderExplicitPartial(view, {}, {});

			expect(importModule).toHaveBeenCalledExactlyOnceWith(script);
			expect(preloadedBy(appConfig)).toEqual(['ecopages-jsx']);
		});

		it('imports a script by the declared key a sealed start reads from the build, as its browser asset is keyed', async () => {
			const { importModule, renderer, appConfig } = createPreloadingApp('lit');
			const linked = eco.component({
				integration: 'lit',
				identity: { id: 'linked', file: 'components/linked.tsx', integration: 'lit' },
				dependencies: { scripts: [{ src: './ui/counter.script.ts', ssr: true }] },
				render: () => '',
			}) as EcoComponent;
			requireAppRuntime(appConfig).sourceKeys.seal({
				declared: {
					components: { './ui/counter.script.ts': 'package:@acme/ui@1.0.0/counter.script.ts' },
				},
				paths: {},
			});
			const Page = Object.assign(() => '', {
				config: { dependencies: { components: [linked] } },
			}) as unknown as EcoComponent;

			await render(renderer, Page);

			expect(importModule).toHaveBeenCalledExactlyOnceWith('package:@acme/ui@1.0.0/counter.script.ts');
		});

		it("keys a Dynamic Page's own ssr script from its identity at a sealed start, reading no file on repeat", async () => {
			const { importModule, renderer, appConfig } = createPreloadingApp('lit');
			const Page = Object.assign(() => '', {
				cache: 'dynamic',
				config: { identity: { id: 'slug', file: 'pages/[slug].tsx', integration: 'lit' } },
				resolveDependencies: async () => ({ scripts: [{ src: './counter.script.ts', ssr: true }] }),
			}) as unknown as EcoComponent;
			requireAppRuntime(appConfig).sourceKeys.seal({ declared: {}, paths: {} });
			const resolved = await renderer.resolvePageDependenciesForRoute({
				file: path.resolve('/app/pages/[slug].tsx'),
				pageModule: { default: Page } as EcoPageFile,
				params: { slug: 'a' },
				query: {},
			});
			const renderPage = () =>
				renderer.render({
					file: path.resolve('/app/pages/[slug].tsx'),
					params: { slug: 'a' },
					query: {},
					props: {},
					metadata: { title: 'Page', description: 'Page' },
					HtmlTemplate: (() => '') as unknown as EcoComponent<HtmlTemplateProps>,
					Page,
					resolvedDependencies: [],
					pageDependencyComponents: resolved?.components,
				} as IntegrationRendererRenderOptions);
			await renderPage();
			const exists = vi.spyOn(fileSystem, 'exists');
			const realpath = vi.spyOn(fileSystem, 'realpath');
			onTestFinished(() => {
				exists.mockRestore();
				realpath.mockRestore();
			});

			await renderPage();

			expect(importModule).toHaveBeenCalledExactlyOnceWith('pages/counter.script.ts');
			expect(exists).not.toHaveBeenCalled();
			expect(realpath).not.toHaveBeenCalled();
		});

		it('evaluates it once when the Ecopages JSX renderer owns the Page', async () => {
			const { importModule, renderer, Page, appConfig } = createPreloadingApp('ecopages-jsx');

			await render(renderer, Page);

			expect(importModule).toHaveBeenCalledOnce();
			expect(preloadedBy(appConfig)).toEqual(['ecopages-jsx']);
		});

		it("hands a Kita Component's script to the own-and-foreign preloader when no Component of a preloading Integration declares it", async () => {
			const { importModule, renderer, appConfig } = createPreloadingApp('lit');
			const Page = Object.assign(() => '', {
				config: { dependencies: { components: [scriptHost('kita-counter', 'kitajs')] } },
			}) as unknown as EcoComponent;

			await render(renderer, Page);

			expect(importModule).toHaveBeenCalledOnce();
			expect(preloadedBy(appConfig)).toEqual(['lit']);
		});

		it('passes the finished document through the renderer a script was assigned to, whoever owns the Page', async () => {
			const { renderer } = createPreloadingApp('ecopages-jsx');
			const Page = Object.assign(() => '', {
				config: { dependencies: { components: [scriptHost('kita-counter', 'kitajs')] } },
			}) as unknown as EcoComponent;

			expect(await render(renderer, Page)).toBe('<doc>[lit]');
		});

		it('leaves the document of a Page with no assigned script unchanged', async () => {
			const { renderer } = createPreloadingApp('lit');
			const Page = Object.assign(() => '', { config: {} }) as unknown as EcoComponent;

			expect(await render(renderer, Page)).toBe('<doc>');
		});

		it('names the Integrations a Page has scripts assigned to', () => {
			const { renderer, Page } = createPreloadingApp('lit');

			expect(renderer.getPageSsrScriptIntegrationNames({ Page })).toEqual(['ecopages-jsx']);
		});

		describe('a script that fails to preload', () => {
			afterEach(() => {
				vi.unstubAllEnvs();
			});

			async function renderWithFailingScript(
				nodeEnv: string,
				staticGenerationActive = false,
				failure: Error = new Error('Unexpected token'),
			) {
				vi.stubEnv('NODE_ENV', nodeEnv);
				vi.spyOn(console, 'warn').mockImplementation(() => {});
				const { importModule, renderer, Page, appConfig } = createPreloadingApp('lit');
				const reportBuildError = vi.fn();
				const hmr: Partial<IHmrManager> = { reportBuildError, invalidateCompiledModules: vi.fn() };
				const runtime = requireAppRuntime(appConfig);
				runtime.build!.hmr = hmr as IHmrManager;
				runtime.staticGenerationActive = staticGenerationActive;
				importModule.mockRejectedValue(failure);
				const html = await render(renderer, Page);
				return { html, reportBuildError };
			}

			it('still renders the Page and shows the failure in the overlay in development', async () => {
				const { html, reportBuildError } = await renderWithFailingScript('development');

				expect(html).toBe('<doc>[ecopages-jsx]');
				expect(reportBuildError).toHaveBeenCalledWith(
					path.resolve('/app/components/counter.script.ts'),
					`Failed to process script ${path.resolve('/app/components/counter.script.ts')}: Unexpected token`,
				);
			});

			it.each([
				['production', true],
				['development', true],
			])(
				'fails the render, naming the script and the cause, in %s with static generation %s',
				async (nodeEnv, staticGenerationActive) => {
					await expect(renderWithFailingScript(nodeEnv, staticGenerationActive)).rejects.toThrow(
						`Failed to preload the ssr script ${script}: Unexpected token`,
					);
				},
			);

			it('tells static generation that an ssr script the build did not find needs a string literal src', async () => {
				await expect(
					renderWithFailingScript(
						'production',
						true,
						new MissingProductionServerModuleError('components/counter.script.ts'),
					),
				).rejects.toThrow(
					`The ssr script ${script} is not in the server build. \`ecopages build\` finds ssr scripts from a string literal \`src\``,
				);
			});

			it('only warns in production outside static generation, as `ecopages start` does', async () => {
				const { reportBuildError } = await renderWithFailingScript('production', false);

				expect(reportBuildError).not.toHaveBeenCalled();
			});
		});

		it('builds a preloader only for an Integration that declares ssrScriptPreload', () => {
			const appConfig = createMockAppConfig({
				integrations: [createMockIntegrationPlugin({ name: 'lit', ssrScriptPreload: 'own' })],
			});
			const Undeclared = createIntegrationRenderer('other', ({ createSsrScriptPreloader }) => {
				createSsrScriptPreloader({
					cacheScope: 'other',
					integrationName: 'other',
				});
				return {};
			});

			expect(() => new Undeclared({ appConfig, assetResolver: testAssetService })).toThrow(
				'Integration "other" builds a custom-element preloader but declares no ssrScriptPreload',
			);
		});
	});
});

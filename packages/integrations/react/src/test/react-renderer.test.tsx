import { afterAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import {
	createMiddleware,
	eco,
	type EcoComponent,
	type EcoComponentConfig,
	type EcoPageFile,
	type HtmlTemplateProps,
	type LayoutProps,
} from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type {
	ComponentRenderInput,
	ComponentRenderResult,
	IntegrationRendererRenderOptions,
	PageBrowserGraphResult,
} from '@ecopages/core/integration';
import { type PageClientPlan, requireAppRuntime } from '@ecopages/core/integration';
import type { ProcessedAsset } from '@ecopages/core/integration';
import { ECO_DOCUMENT_OWNER_ATTRIBUTE } from '@ecopages/core/client';
import { createDeferredIntegrationPlugin, createTestAppConfig } from '@ecopages/testing';
import { describeRendererContract } from '@ecopages/testing/renderer-contract';
import React, { useId, type JSX, type ReactNode } from 'react';
import { ReactRenderer, type ReactRendererConfig } from '../render/react-renderer.ts';
import type { ReactRuntimeModules } from '../render/react-runtime.ts';
import { toRootRelativePath } from '@ecopages/core/build';
import { getIslandComponentKey } from '../hydration/hydration-asset.ts';
import { getForeignSubtreeKey, renderForeignSubtreeBoundary } from '../hydration/foreign-subtree.ts';
import { Page } from './fixture/test-page';

const mockRouterAdapter = {
	name: 'test-router',
	bootstrap: '@test/router/page-bootstrap',
};

const testDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'react-renderer-test-')));

const Config = await createTestAppConfig({
	distDir: testDir,
});

const HtmlTemplate: EcoComponent<HtmlTemplateProps, JSX.Element> = ({ headContent, children }) => (
	<html lang="en">
		<head>{headContent}</head>
		<body>{children}</body>
	</html>
);

const NonReactHtmlTemplate = ({ headContent, children }: HtmlTemplateProps) =>
	`<html lang="en"><head>${headContent ?? ''}</head><body>${children}</body></html>`;

NonReactHtmlTemplate.config = {
	integration: 'html-pages',
	identity: {
		id: 'non-react-html-template',
		file: `${Config.rootDir}/layouts/non-react.html`,
		integration: 'html-pages',
	},
};

const pageFilePath = path.resolve(__dirname, 'fixture/test-page.tsx');

const createAssetProcessingServiceMock = () => ({
	processDependencies: vi.fn(
		async (
			deps: Array<{
				groupedBundle?: { entryName: string };
				attributes?: Record<string, string>;
				name?: string;
				kind?: string;
				packageRole?: string;
			}>,
		) =>
			deps.map((dep) => ({
				kind: dep.kind ?? 'script',
				srcUrl: dep.groupedBundle ? `/assets/${dep.groupedBundle.entryName}.js` : '/assets/mock.js',
				groupedBundle: dep.groupedBundle,
				attributes: dep.attributes,
				packageRole: dep.packageRole,
				filepath: `/dist/${dep.name ?? 'asset'}.js`,
			})),
	),
});

/**
 * Narrows the recording asset service double to the constructor option type in one place.
 */
const asAssetProcessingService = (mock: object) =>
	mock as unknown as ConstructorParameters<typeof ReactRenderer>[0]['assetResolver'];

const renderer = new ReactRenderer({
	appConfig: Config,
	assetResolver: asAssetProcessingService(createAssetProcessingServiceMock()),
	resolvedIntegrationDependencies: [],
});

function createPageClientPlan(currentIntegrationName: string, component: EcoComponent): PageClientPlan {
	return {
		currentIntegrationName,
		integrationNames: new Set([currentIntegrationName, 'react']),
		lazyTriggers: [],
		lazyClientEntries: [],
		lazyConfigs: [],
		islandEntries: [
			{
				file: component.config?.identity?.file ?? pageFilePath,
				integrationName: 'react',
				component,
			},
		],
		sourceComponents: [component],
	};
}

class TestReactRenderer extends ReactRenderer {
	capturedRenderOptions: IntegrationRendererRenderOptions<ReactNode> | undefined;
	htmlTemplate: EcoComponent<HtmlTemplateProps> = HtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;
	importedPageFileOverride?: EcoPageFile;
	shouldHydratePageOverride?: boolean;
	isMdxFileOverride?: boolean;
	pageBrowserGraphOverride?: PageBrowserGraphResult;
	reactRuntimeModulesOverride?: ReactRuntimeModules;

	constructor(options: ConstructorParameters<typeof ReactRenderer>[0]) {
		super(options);

		const originalShouldHydratePage = this.pageModuleService.shouldHydratePage.bind(this.pageModuleService);
		const originalIsMdxFile = this.pageModuleService.isMdxFile.bind(this.pageModuleService);
		const originalProcessDependencies = this.assetResolver.processDependencies.bind(this.assetResolver);

		this.pageModuleService.shouldHydratePage = (() =>
			this.shouldHydratePageOverride ??
			originalShouldHydratePage()) as typeof this.pageModuleService.shouldHydratePage;
		this.pageModuleService.isMdxFile = ((filePath) =>
			this.isMdxFileOverride ?? originalIsMdxFile(filePath)) as typeof this.pageModuleService.isMdxFile;
		this.assetResolver.processDependencies = vi.fn(
			async (...args) =>
				(this.pageBrowserGraphOverride ? [...this.pageBrowserGraphOverride.entryAssets] : undefined) ??
				originalProcessDependencies(...(args as Parameters<typeof originalProcessDependencies>)),
		) as typeof this.assetResolver.processDependencies;
	}

	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps, JSX.Element>> {
		return this.htmlTemplate as EcoComponent<HtmlTemplateProps, JSX.Element>;
	}

	override async render(options: IntegrationRendererRenderOptions<ReactNode>) {
		this.capturedRenderOptions = options;
		return await super.render(options);
	}

	protected override resolveReactRuntimeModules() {
		return this.reactRuntimeModulesOverride ?? super.resolveReactRuntimeModules();
	}

	protected override async importPageFile(file: string): Promise<EcoPageFile> {
		if (this.importedPageFileOverride) {
			return this.importedPageFileOverride;
		}

		return await super.importPageFile(file);
	}
}

const createRenderer = (reactConfig?: ReactRendererConfig) => {
	return new TestReactRenderer({
		appConfig: Config,
		assetResolver: asAssetProcessingService(createAssetProcessingServiceMock()),
		resolvedIntegrationDependencies: [],
		reactConfig,
	});
};

class ImportTestReactRenderer extends ReactRenderer {
	public async importForTest(file: string) {
		return this.importPageFile(file);
	}

	public reactRuntimeModulesForTest() {
		return this.resolveReactRuntimeModules();
	}

	public spyOnPageLoader() {
		return vi.spyOn(this.pageModuleLoaderService, 'importPageFile');
	}
}

const createRendererWithAssets = (reactConfig?: ReactRendererConfig) => {
	const assetResolver = createAssetProcessingServiceMock();

	const testRenderer = new TestReactRenderer({
		appConfig: Config,
		assetResolver: asAssetProcessingService(assetResolver),
		resolvedIntegrationDependencies: [],
		reactConfig,
	});
	return { testRenderer, assetResolver };
};

const HeadedHtmlTemplate: EcoComponent<HtmlTemplateProps, JSX.Element> = ({ headContent, children, metadata }) => (
	<html lang="en">
		<head>
			<title>{metadata.title}</title>
			{headContent}
		</head>
		<body>{children}</body>
	</html>
);

describeRendererContract({
	name: 'react',
	errorPrefix: 'Error rendering page',
	async createRenderer({ integrations, processDependencies }) {
		const testRenderer = new TestReactRenderer({
			appConfig: await createTestAppConfig({ distDir: testDir, integrations }),
			assetResolver: {
				processDependencies: vi.fn(async (deps: Array<{ groupedBundle?: unknown }>, ...rest: unknown[]) =>
					deps.some((dep) => dep.groupedBundle)
						? createAssetProcessingServiceMock().processDependencies(deps as never)
						: (processDependencies as (...args: unknown[]) => unknown)(deps, ...rest),
				),
			} as never,
			resolvedIntegrationDependencies: [],
		});
		testRenderer.htmlTemplate = HeadedHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;
		return testRenderer;
	},
	makeComponent({ tag, acceptsChildren, asLayout, config, embed }) {
		const Tag = tag as 'section';
		const identity =
			config?.identity ??
			(asLayout
				? { id: 'contract-layout', file: `${Config.rootDir}/layouts/contract.tsx`, integration: 'react' }
				: undefined);
		const dependencies = { ...config?.dependencies, ...(embed ? { components: embed } : {}) };
		const renderMarkup = (props: Record<string, unknown>) => (
			<Tag>
				{props.text as string | undefined}
				{acceptsChildren ? (props.children as React.ReactNode) : undefined}
				{(embed ?? []).map((Widget, index) => (
					<React.Fragment key={index}>
						{(Widget as unknown as (props: object) => React.ReactNode)({})}
					</React.Fragment>
				))}
			</Tag>
		);

		return (asLayout
			? eco.layout<JSX.Element>({
					integration: 'react',
					identity,
					dependencies,
					render: (props) => renderMarkup({ ...props }),
				})
			: eco.component<Record<string, unknown>, JSX.Element>({
					integration: 'react',
					identity,
					dependencies,
					render: renderMarkup,
				})) as unknown as EcoComponent;
	},
	makeView({ text, layout, title, fail }) {
		return eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			layout: layout as never,
			metadata: () => ({ title: title ?? 'Contract', description: title ?? 'Contract' }),
			render: () => {
				if (fail) {
					throw new Error(fail);
				}
				return <section>{text}</section>;
			},
		}) as unknown as EcoComponent;
	},
});

describe('ReactRenderer', () => {
	describe('renderComponent', () => {
		it('should compose React element children without escaping nested markup', async () => {
			const testRenderer = createRenderer();
			const Wrapper = (({ children }: { children?: React.ReactNode }) => (
				<section>{children}</section>
			)) as unknown as EcoComponent<{
				children?: React.ReactNode;
			}>;
			const Inner = (() => <p>Nested</p>) as unknown as EcoComponent<object>;

			const result = await testRenderer.renderComponent({
				component: Wrapper,
				props: {},
				children: React.createElement(Inner, {}),
			});

			expect(result.html).toContain('<section><p>Nested</p></section>');
		});

		it('should report non-attachable boundaries for fragment output', async () => {
			const testRenderer = createRenderer();
			const Component = (() => (
				<>
					<span>One</span>
					<span>Two</span>
				</>
			)) as unknown as EcoComponent<object>;

			const result = await testRenderer.renderComponent({
				component: Component,
				props: {},
			});

			expect(result.canAttachAttributes).toBe(false);
			expect(result.html).toContain('<span>One</span>');
		});

		it("builds hydration assets for a React island on another Integration's page", async () => {
			const { testRenderer } = createRendererWithAssets();
			const Component = ((props: { title: string }) => <h3>{props.title}</h3>) as unknown as EcoComponent<{
				title: string;
			}>;
			Component.config = {
				identity: { id: 'component-id', file: pageFilePath, integration: 'react', defaultPage: true },
			};

			const islandAssets = await testRenderer.buildPageClientBrowserAssets(
				createPageClientPlan('kitajs', Component),
			);

			expect(islandAssets.processedAssets).toEqual([
				expect.objectContaining({
					attributes: expect.objectContaining({ 'data-eco-script-id': 'ecopages-react-island-bootstrap' }),
				}),
				expect.objectContaining({
					srcUrl: expect.stringMatching(/^\/assets\/ecopages-react-island-\d+\.js$/),
					groupedBundle: expect.objectContaining({
						entryName: expect.stringMatching(/^ecopages-react-island-\d+$/),
					}),
				}),
			]);
		});

		it('starts the ids of an island with its component id, so two islands share none', async () => {
			const { testRenderer } = createRendererWithAssets();
			const Component = (() => <i id={useId()} />) as unknown as EcoComponent;
			Component.config = { identity: { id: 'component-id', file: pageFilePath, integration: 'react' } };
			const renderIsland = async (componentInstanceId: string) =>
				(
					await testRenderer.renderComponent({
						component: Component,
						props: {},
						integrationContext: { componentInstanceId },
					})
				).html;

			expect(await renderIsland('island-1')).toContain('id="_island-1R_0_"');
			expect(await renderIsland('island-2')).toContain('id="_island-2R_0_"');
		});

		it('stamps an attachable component root as an island host', async () => {
			const { testRenderer } = createRendererWithAssets();
			const Component = ((props: { title: string }) => <h3>{props.title}</h3>) as unknown as EcoComponent<{
				title: string;
			}>;
			Component.config = {
				identity: {
					id: 'component-id',
					file: pageFilePath,
					integration: 'react',
					defaultPage: true,
				},
			};

			const result = await testRenderer.renderComponent({
				component: Component,
				props: { title: 'Island' },
				integrationContext: { componentInstanceId: 'island-1' },
			});

			expect(result.canAttachAttributes).toBe(true);
			expect(result.html).toBe('<eco-island style="display:contents"><h3>Island</h3></eco-island>');
			expect(result.html).not.toContain('<div');
			expect(result.rootAttributes?.['data-eco-island']).toBe('');
			expect(result.rootAttributes?.['data-eco-island-integration']).toBe('react');
			expect(result.rootAttributes?.['data-eco-component-id']).toBe('island-1');
			expect(result.rootAttributes?.['data-eco-component-key']).toBe(
				getIslandComponentKey(toRootRelativePath(Config.rootDir, pageFilePath), Component.config),
			);
			expect(result.rootAttributes?.['data-eco-props']).toBe(btoa(JSON.stringify({ title: 'Island' })));
		});

		it('resolves pending lazy scripts to the grouped browser output URL', async () => {
			const { testRenderer } = createRendererWithAssets();
			const lazyPagePath = `${Config.rootDir}/src/pages/lazy-client.tsx`;
			const Component = (() => <div>Page</div>) as unknown as EcoComponent<object>;
			Component.config = {
				identity: {
					id: 'lazy-page',
					file: 'src/pages/lazy-client.tsx',
					integration: 'react',
					defaultPage: true,
				},
				dependencies: {
					scripts: [{ src: './lazy-client.ts', lazy: { 'on:interaction': 'click' } }],
				},
			};
			await testRenderer.executeExplicitView(Component, {}, { file: lazyPagePath });

			const renderOptions = testRenderer.capturedRenderOptions;
			const lazyOutputUrl = renderOptions?.pagePackage?.assets.find(
				(asset) => asset.attributes?.['data-eco-lazy-key'],
			)?.srcUrl;

			expect(lazyOutputUrl).toBeDefined();
			const pageClientPlan = (renderOptions as unknown as { pageClientPlan?: PageClientPlan } | undefined)
				?.pageClientPlan;
			expect(pageClientPlan?.lazyTriggers).toHaveLength(1);
			expect(pageClientPlan?.lazyTriggers[0]?.rules).toEqual([
				{ 'on:interaction': { value: 'click', scripts: [lazyOutputUrl] } },
			]);
		});

		it('does not stamp an island host when no componentInstanceId is provided', async () => {
			const { testRenderer, assetResolver } = createRendererWithAssets({
				routerAdapter: mockRouterAdapter,
			});
			const Component = ((props: { title: string }) => <h3>{props.title}</h3>) as unknown as EcoComponent<{
				title: string;
			}>;
			Component.config = {
				identity: {
					id: 'component-id',
					file: pageFilePath,
					integration: 'react',
					defaultPage: true,
				},
			};

			const result = await testRenderer.renderComponent({
				component: Component,
				props: { title: 'Page child' },
			});

			expect(result.canAttachAttributes).toBe(true);
			expect(result.rootAttributes).toBeUndefined();
			expect(assetResolver.processDependencies).not.toHaveBeenCalled();
		});

		it('should preserve resolved child html without escaping and skip the parent island host', async () => {
			const { testRenderer, assetResolver } = createRendererWithAssets();
			const Component = (({ title, children }: { title: string; children?: React.ReactNode }) => (
				<section>
					<h3>{title}</h3>
					<div data-slot>{children}</div>
				</section>
			)) as unknown as EcoComponent<{
				title: string;
				children?: React.ReactNode;
			}>;
			Component.config = {
				identity: {
					id: 'component-id',
					file: pageFilePath,
					integration: 'react',
					defaultPage: true,
				},
			};

			const result = await testRenderer.renderComponent({
				component: Component,
				props: { title: 'Parent' },
				children: '<span data-child="true">Nested child</span>',
				integrationContext: { componentInstanceId: 'island-1' },
			});

			expect(result.html).toContain('<div data-slot="true"><span data-child="true">Nested child</span></div>');
			expect(result.html).not.toContain('&lt;span');
			expect(result.rootAttributes).toBeUndefined();
			expect(assetResolver.processDependencies).not.toHaveBeenCalled();
		});

		it('serializes exactly the props an island was given', async () => {
			const { testRenderer } = createRendererWithAssets();
			const Component = ((props: { title: string }) => <h3>{props.title}</h3>) as unknown as EcoComponent<{
				title: string;
			}>;
			Component.config = {
				identity: {
					id: 'component-id',
					file: pageFilePath,
					integration: 'react',
					defaultPage: true,
				},
			};

			const result = await testRenderer.renderComponent({
				component: Component,
				props: { title: 'Island' },
				integrationContext: { componentInstanceId: 'island-1' },
			});

			expect(result.rootAttributes?.['data-eco-props']).toBe(btoa(JSON.stringify({ title: 'Island' })));
		});

		it('should resolve foreign boundaries inside React and preserve upstream child html', async () => {
			const deferredRenderComponent = vi.fn(
				async (input: ComponentRenderInput): Promise<ComponentRenderResult> => ({
					html: `<aside data-slot="true">${input.children ?? ''}<button data-testid="deferred-widget">Deferred widget</button></aside>`,
					canAttachAttributes: true,
					integrationName: 'deferred',
					rootAttributes: {
						'data-eco-component-id':
							(input.integrationContext as { componentInstanceId?: string } | undefined)
								?.componentInstanceId ?? 'missing',
					},
				}),
			);

			const deferredPlugin = createDeferredIntegrationPlugin({
				renderComponent: deferredRenderComponent,
			});
			const config = await createTestAppConfig({
				distDir: testDir,
				integrations: [deferredPlugin],
			});

			const testRenderer = new TestReactRenderer({
				appConfig: config,
				assetResolver: {
					processDependencies: vi.fn(async () => []),
				} as any,
				resolvedIntegrationDependencies: [],
			});

			const DeferredShell = eco.component<{ children?: React.ReactNode }, string>({
				identity: {
					id: 'deferred-shell',
					file: `${Config.rootDir}/components/deferred-shell.deferred.tsx`,
					integration: 'deferred',
				},
				integration: 'deferred',
				render: () => '',
			});

			const Shell = eco.component<{ label: string; children?: React.ReactNode }, JSX.Element>({
				integration: 'react',
				dependencies: {
					components: [DeferredShell],
				},
				render: ({ label, children }) => (
					<section>
						<h2>{label}</h2>
						{DeferredShell({ children }) as unknown as React.ReactNode}
					</section>
				),
			});

			const result = await testRenderer.renderComponentWithForeignChildren({
				component: Shell,
				props: { label: 'Host' },
				children: '<span data-child="true">Child</span>',
				integrationContext: { componentInstanceId: 'host' },
			});

			expect(result.html).toContain('<h2>Host</h2>');
			expect(result.html).toContain(
				'<aside data-slot="true" data-eco-component-id="host_n_1"><span data-child="true">Child</span><button data-testid="deferred-widget">Deferred widget</button></aside>',
			);
			expect(deferredRenderComponent).toHaveBeenCalledTimes(1);
		});

		it('keeps a React island host when its root is a queued foreign component', async () => {
			const deferredPlugin = createDeferredIntegrationPlugin({
				renderComponent: async (): Promise<ComponentRenderResult> => ({
					html: '<button>Foreign root</button>',
					canAttachAttributes: true,
					integrationName: 'deferred',
				}),
			});
			const config = await createTestAppConfig({ distDir: testDir, integrations: [deferredPlugin] });
			const testRenderer = new TestReactRenderer({
				appConfig: config,
				assetResolver: { processDependencies: vi.fn(async () => []) } as any,
				resolvedIntegrationDependencies: [],
			});
			const DeferredWidget = eco.component<{}, string>({
				identity: {
					id: 'deferred-root',
					file: `${Config.rootDir}/components/deferred-root.deferred.tsx`,
					integration: 'deferred',
				},
				integration: 'deferred',
				render: () => '',
			});
			const ForeignWidget = DeferredWidget as unknown as React.ComponentType;
			const Island = eco.component<Record<string, never>, JSX.Element>({
				identity: { id: 'react-island', file: pageFilePath, integration: 'react', defaultPage: true },
				integration: 'react',
				dependencies: { components: [DeferredWidget] },
				render: () => <ForeignWidget />,
			});

			const result = await testRenderer.renderComponentWithForeignChildren({
				component: Island,
				props: {},
				integrationContext: { componentInstanceId: 'island-foreign-root' },
			});

			expect(result.html).toBe(
				`<eco-island style="display:contents">${renderForeignSubtreeBoundary(
					getForeignSubtreeKey(DeferredWidget, {}),
					'<button>Foreign root</button>',
				)}</eco-island>`,
			);
			expect(result.rootAttributes?.['data-eco-component-id']).toBe('island-foreign-root');
		});

		it('does not wrap a foreign Component in a multi-root island that emits no island host', async () => {
			const deferredPlugin = createDeferredIntegrationPlugin({
				renderComponent: async (): Promise<ComponentRenderResult> => ({
					html: '<button>Foreign</button>',
					canAttachAttributes: true,
					integrationName: 'deferred',
				}),
			});
			const config = await createTestAppConfig({ distDir: testDir, integrations: [deferredPlugin] });
			const testRenderer = new TestReactRenderer({
				appConfig: config,
				assetResolver: { processDependencies: vi.fn(async () => []) } as any,
				resolvedIntegrationDependencies: [],
			});
			const DeferredWidget = eco.component<{}, string>({
				identity: {
					id: 'deferred-multi-root',
					file: `${Config.rootDir}/components/deferred-multi-root.deferred.tsx`,
					integration: 'deferred',
				},
				integration: 'deferred',
				render: () => '',
			});
			const ForeignWidget = DeferredWidget as unknown as React.ComponentType;
			const Island = eco.component<Record<string, never>, JSX.Element>({
				identity: {
					id: 'react-multi-root-island',
					file: pageFilePath,
					integration: 'react',
					defaultPage: true,
				},
				integration: 'react',
				dependencies: { components: [DeferredWidget] },
				render: () => (
					<>
						<h2>Title</h2>
						<ForeignWidget />
					</>
				),
			});

			const result = await testRenderer.renderComponentWithForeignChildren({
				component: Island,
				props: {},
				integrationContext: { componentInstanceId: 'island-multi-root' },
			});

			expect(result.html).toBe('<h2>Title</h2><button>Foreign</button>');
			expect(result.rootAttributes).toBeUndefined();
		});

		it('wraps a foreign Component in a Foreign Subtree boundary that hydration keeps', async () => {
			const litPlugin = createDeferredIntegrationPlugin({
				name: 'lit',
				extensions: ['.lit.tsx'],
				renderComponent: async (): Promise<ComponentRenderResult> => ({
					html: '<lit-counter count="1"><template shadowrootmode="open">1</template></lit-counter>',
					canAttachAttributes: true,
					integrationName: 'lit',
				}),
			});
			const config = await createTestAppConfig({ distDir: testDir, integrations: [litPlugin] });
			const testRenderer = new TestReactRenderer({
				appConfig: config,
				assetResolver: { processDependencies: vi.fn(async () => []) } as any,
				resolvedIntegrationDependencies: [],
			});
			const LitCounter = eco.component<{ count: number }, string>({
				identity: {
					id: 'lit-counter',
					file: `${Config.rootDir}/components/lit-counter.lit.tsx`,
					integration: 'lit',
				},
				render: () => '',
			});
			const ForeignCounter = LitCounter as unknown as React.ComponentType<{ count: number }>;
			const Page = eco.component<Record<string, never>, JSX.Element>({
				identity: { id: 'react-page', file: pageFilePath, integration: 'react', defaultPage: true },
				dependencies: { components: [LitCounter] },
				render: () => (
					<main>
						<ForeignCounter count={1} />
					</main>
				),
			});

			testRenderer.shouldHydratePageOverride = true;

			const result = await testRenderer.renderComponentWithForeignChildren({ component: Page, props: {} });

			expect(result.html).toBe(
				`<main>${renderForeignSubtreeBoundary(
					getForeignSubtreeKey(LitCounter, { count: 1 }),
					'<lit-counter count="1"><template shadowrootmode="open">1</template></lit-counter>',
				)}</main>`,
			);
		});

		it('keeps a foreign table row in its table when the Page does not hydrate', async () => {
			const litPlugin = createDeferredIntegrationPlugin({
				name: 'lit',
				extensions: ['.lit.tsx'],
				renderComponent: async (): Promise<ComponentRenderResult> => ({
					html: '<tr><td>Row</td></tr>',
					canAttachAttributes: true,
					integrationName: 'lit',
				}),
			});
			const config = await createTestAppConfig({ distDir: testDir, integrations: [litPlugin] });
			const testRenderer = new TestReactRenderer({
				appConfig: config,
				assetResolver: { processDependencies: vi.fn(async () => []) } as any,
				resolvedIntegrationDependencies: [],
			});
			const LitRow = eco.component<Record<string, never>, string>({
				identity: { id: 'lit-row', file: `${Config.rootDir}/components/lit-row.lit.tsx`, integration: 'lit' },
				render: () => '',
			});
			const ForeignRow = LitRow as unknown as React.ComponentType;
			const Page = eco.component<Record<string, never>, JSX.Element>({
				identity: { id: 'react-table-page', file: pageFilePath, integration: 'react', defaultPage: true },
				dependencies: { components: [LitRow] },
				render: () => (
					<table>
						<tbody>
							<ForeignRow />
						</tbody>
					</table>
				),
			});
			testRenderer.shouldHydratePageOverride = false;

			const result = await testRenderer.renderComponentWithForeignChildren({ component: Page, props: {} });

			expect(result.html).toBe('<table><tbody><tr><td>Row</td></tr></tbody></table>');
		});

		it('wraps a foreign table row in a boundary when the Page hydrates', async () => {
			const litPlugin = createDeferredIntegrationPlugin({
				name: 'lit',
				extensions: ['.lit.tsx'],
				renderComponent: async (): Promise<ComponentRenderResult> => ({
					html: '<tr><td>Row</td></tr>',
					canAttachAttributes: true,
					integrationName: 'lit',
				}),
			});
			const config = await createTestAppConfig({ distDir: testDir, integrations: [litPlugin] });
			const testRenderer = new TestReactRenderer({
				appConfig: config,
				assetResolver: { processDependencies: vi.fn(async () => []) } as any,
				resolvedIntegrationDependencies: [],
			});
			const LitRow = eco.component<Record<string, never>, string>({
				identity: { id: 'lit-row', file: `${Config.rootDir}/components/lit-row.lit.tsx`, integration: 'lit' },
				render: () => '',
			});
			const ForeignRow = LitRow as unknown as React.ComponentType;
			const Page = eco.component<Record<string, never>, JSX.Element>({
				identity: { id: 'react-table-page', file: pageFilePath, integration: 'react', defaultPage: true },
				dependencies: { components: [LitRow] },
				render: () => (
					<main>
						<ForeignRow />
					</main>
				),
			});
			testRenderer.shouldHydratePageOverride = true;

			const result = await testRenderer.renderComponentWithForeignChildren({ component: Page, props: {} });

			expect(result.html).toBe(
				`<main>${renderForeignSubtreeBoundary(getForeignSubtreeKey(LitRow, {}), '<tr><td>Row</td></tr>')}</main>`,
			);
		});

		it('leaves a Foreign Subtree in the document head unwrapped', async () => {
			const litPlugin = createDeferredIntegrationPlugin({
				name: 'lit',
				extensions: ['.lit.tsx'],
				renderComponent: async (): Promise<ComponentRenderResult> => ({
					html: '<meta name="lit" content="1">',
					canAttachAttributes: true,
					integrationName: 'lit',
				}),
			});
			const config = await createTestAppConfig({ distDir: testDir, integrations: [litPlugin] });
			const testRenderer = new TestReactRenderer({
				appConfig: config,
				assetResolver: { processDependencies: vi.fn(async () => []) } as any,
				resolvedIntegrationDependencies: [],
			});
			const LitMeta = eco.component<Record<string, never>, string>({
				identity: { id: 'lit-meta', file: `${Config.rootDir}/components/lit-meta.lit.tsx`, integration: 'lit' },
				render: () => '',
			});
			const ForeignMeta = LitMeta as unknown as React.ComponentType;
			const Shell = eco.component<Record<string, never>, JSX.Element>({
				identity: { id: 'react-shell', file: pageFilePath, integration: 'react', defaultPage: true },
				dependencies: { components: [LitMeta] },
				render: () => (
					<html>
						<head>
							<ForeignMeta />
						</head>
						<body />
					</html>
				),
			});

			testRenderer.shouldHydratePageOverride = true;

			const result = await testRenderer.renderComponentWithForeignChildren({ component: Shell, props: {} });

			expect(result.html).toContain('<head><meta name="lit" content="1"></head>');
		});

		it('returns island host metadata with the component render result', async () => {
			const { testRenderer } = createRendererWithAssets();
			const Component = ((props: { title: string }) => <h3>{props.title}</h3>) as unknown as EcoComponent<{
				title: string;
			}>;
			Component.config = {
				identity: {
					id: 'component-id',
					file: pageFilePath,
					integration: 'react',
					defaultPage: true,
				},
			};

			const result = await testRenderer.renderComponentWithForeignChildren({
				component: Component,
				props: { title: 'Island' },
				integrationContext: { componentInstanceId: 'island-1' },
			});

			expect(result).toMatchObject({
				html: '<eco-island style="display:contents"><h3>Island</h3></eco-island>',
				rootAttributes: {
					'data-eco-component-id': 'island-1',
					'data-eco-component-key': getIslandComponentKey(
						toRootRelativePath(Config.rootDir, pageFilePath),
						Component.config,
					),
					'data-eco-props': btoa(JSON.stringify({ title: 'Island' })),
					'data-eco-island': '',
					'data-eco-island-integration': 'react',
				},
				canAttachAttributes: true,
				integrationName: 'react',
			});
		});

		it('does not attach host attributes to fragment boundaries', async () => {
			const testRenderer = createRenderer();
			const Component = (() => (
				<>
					<span>One</span>
					<span>Two</span>
				</>
			)) as unknown as EcoComponent<object>;

			const result = await testRenderer.renderComponentWithForeignChildren({
				component: Component,
				props: {},
			});

			expect(result.canAttachAttributes).toBe(false);
			expect(result.rootAttributes).toBeUndefined();
			expect(result.integrationName).toBe('react');
			expect(result.html).toContain('<span>One</span>');
			expect(result.html).toContain('<span>Two</span>');
		});
	});

	it('loads React from the server graph the app runs from, not from a React in the folder above it', async () => {
		const appDir = path.join(testDir, 'graph-react');
		const graphDir = path.join(appDir, 'dist/server');
		const writePackage = (nodeModules: string, marker: string) => {
			for (const [name, files] of Object.entries({
				react: { 'index.js': `module.exports = { marker: '${marker}' };` },
				'react-dom': {
					'static.js': `module.exports = { marker: '${marker}' };`,
					'server.js': `module.exports = { marker: '${marker}' };`,
					'server.node.js': `module.exports = { marker: '${marker}' };`,
				},
			})) {
				const dir = path.join(nodeModules, name);
				mkdirSync(dir, { recursive: true });
				writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '19.0.0' }));
				for (const [file, content] of Object.entries(files)) writeFileSync(path.join(dir, file), content);
			}
		};
		writePackage(path.join(graphDir, 'node_modules'), 'graph');
		writePackage(path.join(appDir, 'node_modules'), 'decoy');
		const appConfig = await createTestAppConfig({ rootDir: appDir });
		requireAppRuntime(appConfig).serverGraph = { dir: graphDir, cwd: appDir };
		const renderer = new ImportTestReactRenderer({
			appConfig,
			assetResolver: asAssetProcessingService(createAssetProcessingServiceMock()),
			resolvedIntegrationDependencies: [],
		});

		const modules = renderer.reactRuntimeModulesForTest() as unknown as Record<string, { marker: string }>;

		expect(Object.values(modules).map(({ marker }) => marker)).toEqual(['graph', 'graph', 'graph', 'graph']);
	});

	it('should render boundaries with the app-scoped React runtime', async () => {
		const appReact = { ...React };
		const appReactDomStatic = { ...(await import('react-dom/static')) };
		const createElement = vi.spyOn(appReact, 'createElement');
		const prerenderToNodeStream = vi.spyOn(appReactDomStatic, 'prerenderToNodeStream');
		const testRenderer = createRenderer();
		testRenderer.reactRuntimeModulesOverride = {
			react: appReact,
			reactDomStatic: appReactDomStatic,
			reactDomServer: await import('react-dom/server'),
			reactDomServerNode: await import('react-dom/server.node'),
		};

		const ForeignSubtree = eco.component<{ label: string }, JSX.Element>({
			integration: 'react',
			render: ({ label }) => <section>{label}</section>,
		});

		const result = await testRenderer.renderComponentWithForeignChildren({
			component: ForeignSubtree,
			props: { label: 'Hello' },
		});

		expect(result.html).toBe('<section>Hello</section>');
		expect(createElement).toHaveBeenCalledWith(ForeignSubtree, { label: 'Hello' });
		expect(prerenderToNodeStream).toHaveBeenCalledTimes(1);
	});

	afterAll(() => {
		rmSync(testDir, { recursive: true, force: true });
	});

	it('should render the page', async () => {
		const body = await renderer.render({
			params: {},
			query: {},
			props: {},
			resolvedDependencies: [],
			file: pageFilePath,
			metadata: {
				title: 'Test Page',
				description: 'Test Description',
			},
			dependencies: {
				scripts: [],
				stylesheets: [],
			},
			Page,
			HtmlTemplate,
		});

		const text = await new Response(body as BodyInit).text();
		expect(text).toContain('<div>Hello World</div>');
		expect(text.match(/<!DOCTYPE html>/gi)).toHaveLength(1);
	});

	it('keeps a Not Found HttpError thrown by a Page', async () => {
		const testRenderer = createRenderer();
		const notFound = HttpError.NotFound('Unknown content entry');
		const ThrowingPage = eco.page({
			integration: 'react',
			render: () => {
				throw notFound;
			},
		});

		await expect(
			testRenderer.render({
				params: {},
				query: {},
				props: {},
				resolvedDependencies: [],
				file: pageFilePath,
				metadata: {
					title: 'Test Page',
					description: 'Test Description',
				},
				Page: ThrowingPage,
				HtmlTemplate,
			}),
		).rejects.toBe(notFound);
	});

	it('serializes route params and query over conflicting page props', async () => {
		const testRenderer = createRenderer();
		const htmlTemplateMock = vi.fn(({ children }: HtmlTemplateProps) => children as unknown as ReactNode);

		await testRenderer.render({
			params: { slug: 'route-value' },
			query: { preview: 'route-value' },
			props: { title: 'Page title' },
			pageProps: {
				title: 'Page title',
				params: { slug: 'props-value' },
				query: { preview: 'props-value' },
			},
			resolvedDependencies: [],
			file: pageFilePath,
			metadata: { title: 'Test Page', description: 'Test Description' },
			Page,
			HtmlTemplate: htmlTemplateMock as IntegrationRendererRenderOptions<ReactNode>['HtmlTemplate'],
		});

		expect(htmlTemplateMock.mock.calls[0]?.[0]?.pageProps).toEqual({
			title: 'Page title',
			params: { slug: 'route-value' },
			query: { preview: 'route-value' },
		});
	});

	it('should keep emitting route hydration assets in development', async () => {
		const testRenderer = createRenderer();
		const hydrationAssets = [
			{
				kind: 'script',
				filepath: '/virtual/react-hydration.js',
				srcUrl: '/assets/page.js',
				packageRole: 'page-module',
			},
		] as any;

		testRenderer.importedPageFileOverride = {
			default: Page,
			config: {},
		} as EcoPageFile;
		testRenderer.shouldHydratePageOverride = true;
		testRenderer.isMdxFileOverride = false;
		testRenderer.pageBrowserGraphOverride = { entryAssets: hydrationAssets, chunkAssets: [] };

		vi.stubEnv('NODE_ENV', 'development');

		await testRenderer.execute({ file: pageFilePath, params: {}, query: {} });

		expect(testRenderer.capturedRenderOptions?.pagePackage).toEqual(
			expect.objectContaining({
				assets: expect.arrayContaining(hydrationAssets),
			}),
		);
	});

	it('skips hydration assets for pages unless a router or forceBrowserGraph is set', async () => {
		const withoutForce = createRenderer();
		const withForce = createRenderer({ forceBrowserGraph: true });
		const createPageModule = (file: string) => {
			const declared: typeof Page = () => <div>Hello World</div>;
			declared.config = { identity: { id: file, file, integration: 'react', defaultPage: true } };
			return { default: declared, config: {} } as EcoPageFile;
		};

		const withoutForceSpy = vi.spyOn(withoutForce.hydrationAssetService, 'createPageBrowserGraphDependencies');
		const withForceSpy = vi.spyOn(withForce.hydrationAssetService, 'createPageBrowserGraphDependencies');
		withoutForce.importedPageFileOverride = createPageModule(`${Config.rootDir}/src/pages/without-force.tsx`);
		withForce.importedPageFileOverride = createPageModule(`${Config.rootDir}/src/pages/with-force.tsx`);

		await withoutForce.execute({ file: `${Config.rootDir}/src/pages/without-force.tsx`, params: {}, query: {} });
		await withForce.execute({ file: `${Config.rootDir}/src/pages/with-force.tsx`, params: {}, query: {} });

		expect(withoutForceSpy).not.toHaveBeenCalled();
		expect(withForceSpy).toHaveBeenCalledWith(`${Config.rootDir}/src/pages/with-force.tsx`);
	});

	it.each([
		{ router: 'a router', reactConfig: { routerAdapter: mockRouterAdapter }, shell: 'React', Html: HtmlTemplate },
		{
			router: 'a router',
			reactConfig: { routerAdapter: mockRouterAdapter },
			shell: 'other',
			Html: NonReactHtmlTemplate,
		},
		{ router: 'no router', reactConfig: { forceBrowserGraph: true }, shell: 'React', Html: HtmlTemplate },
		{ router: 'no router', reactConfig: { forceBrowserGraph: true }, shell: 'other', Html: NonReactHtmlTemplate },
	])('writes the page data of a hydrating Page once, with $router in a $shell Html template', async (scenario) => {
		const testRenderer = createRenderer(scenario.reactConfig);
		testRenderer.htmlTemplate = scenario.Html as unknown as EcoComponent<HtmlTemplateProps>;
		testRenderer.importedPageFileOverride = { default: Page, config: {} } as EcoPageFile;

		const { body } = await testRenderer.execute({ file: pageFilePath, params: {}, query: {} });
		const html = await new Response(body as BodyInit).text();

		expect(html.match(/<script id="__ECO_PAGE_DATA__" type="application\/json">/g)).toHaveLength(1);
		expect(html).toMatch(/"moduleUrl":"\/assets\/[^"]+"/);
	});

	it('writes no page data for a Page that never hydrates', async () => {
		const testRenderer = createRenderer();
		testRenderer.importedPageFileOverride = { default: Page, config: {} } as EcoPageFile;

		const { body } = await testRenderer.execute({ file: pageFilePath, params: {}, query: {} });

		expect(await new Response(body as BodyInit).text()).not.toContain('__ECO_PAGE_DATA__');
	});

	describe('a document the browser cannot hydrate', () => {
		const layoutFile = `${Config.rootDir}/src/layouts/body-layout.tsx`;
		const BodyLayout = eco.layout<JSX.Element>({
			integration: 'react',
			identity: { id: 'body-layout', file: layoutFile, integration: 'react' },
			render: ({ children }) => <body className="site">{children}</body>,
		});
		const PageInBodyLayout = eco.page({
			integration: 'react',
			identity: { id: 'in-body-layout', file: pageFilePath, integration: 'react', defaultPage: true },
			layout: BodyLayout,
			render: () => <h1>Hello</h1>,
		});
		const BodylessHtml: EcoComponent<HtmlTemplateProps, JSX.Element> = ({ children }) => (
			<html lang="en">
				<head />
				{children}
			</html>
		);
		const renderPage = async (testRenderer: TestReactRenderer, page: unknown, html: unknown) => {
			testRenderer.htmlTemplate = html as EcoComponent<HtmlTemplateProps>;
			testRenderer.importedPageFileOverride = { default: page } as EcoPageFile;
			const { body } = await testRenderer.execute({ file: pageFilePath, params: {}, query: {} });
			return await new Response(body as BodyInit).text();
		};

		it.each<[string, (children: ReactNode) => JSX.Element]>([
			['<body>', (children) => <body>{children}</body>],
			[
				'<head> and <body>',
				(children) => (
					<>
						<head>
							<meta name="author" content="Ada" />
						</head>
						<body>{children}</body>
					</>
				),
			],
			['<html>', (children) => <html lang="en">{children}</html>],
			[
				'<body> in another element',
				(children) => (
					<div className="root">
						<body>{children}</body>
					</div>
				),
			],
		])('fails and names the Layout when a Layout of a hydrating Page renders %s', async (_name, render) => {
			const Layout = eco.layout<JSX.Element>({
				integration: 'react',
				identity: { id: 'body-layout', file: layoutFile, integration: 'react' },
				render: ({ children }) => render(children),
			});
			const page = eco.page({
				integration: 'react',
				identity: { id: 'in-body-layout', file: pageFilePath, integration: 'react', defaultPage: true },
				layout: Layout,
				render: () => <h1>Hello</h1>,
			});
			const rendering = renderPage(createRenderer({ routerAdapter: mockRouterAdapter }), page, BodylessHtml);

			await expect(rendering).rejects.toThrow(
				/In the Html template, src\/includes\/html\.\S+, render <body>{children}<\/body>/,
			);
			await expect(rendering).rejects.toThrow(`return a fragment in its place: <>...</>`);
			await expect(rendering).rejects.toThrow(`\n   - ${pageFilePath}\n   - ${layoutFile}\n`);
		});

		it('fails and names the Page when its Page Package has no Page module', async () => {
			const testRenderer = createRenderer({ routerAdapter: mockRouterAdapter });
			vi.spyOn(testRenderer.hydrationAssetService, 'createPageBrowserGraphDependencies').mockResolvedValue([]);

			const rendering = renderPage(testRenderer, Page, HtmlTemplate);

			await expect(rendering).rejects.toThrow(
				`${pageFilePath} hydrates in the browser, but its Page Package has no Page module`,
			);
			await expect(rendering).rejects.toThrow('an earlier build or asset error in the log');
		});

		it('keeps a <body> in the Layout of a Page that never hydrates', async () => {
			const html = await renderPage(createRenderer(), PageInBodyLayout, BodylessHtml);

			expect(html).toContain('<body class="site"><h1>Hello</h1></body>');
		});

		it('fails when the Html template has no <head> to write the scripts and data to', async () => {
			const HeadlessHtml = Object.assign(
				({ children }: HtmlTemplateProps) => `<html lang="en"><body>${children}</body></html>`,
				{ config: NonReactHtmlTemplate.config },
			);

			await expect(
				renderPage(createRenderer({ routerAdapter: mockRouterAdapter }), Page, HeadlessHtml),
			).rejects.toThrow('The Html template renders no <head>');
		});
	});

	describe('page data from a Dynamic Page whose middleware provides a secret', () => {
		const SECRET_TOKEN = 'tok-never-in-the-browser';
		const session = createMiddleware((_ctx, next) =>
			next({ session: { token: SECRET_TOKEN, user: { id: 'u1', name: 'Ada' } } }),
		);
		const Shell = eco.layout<JSX.Element, LayoutProps<JSX.Element> & { name?: string }>({
			integration: 'react',
			identity: { id: 'dashboard-shell', file: pageFilePath, integration: 'react', defaultPage: true },
			render: ({ children, name }) => <main data-name={name}>{children}</main>,
		});
		const Dashboard = eco.page({
			integration: 'react',
			identity: { id: 'dashboard', file: pageFilePath, integration: 'react', defaultPage: true },
			cache: 'dynamic',
			middleware: [session],
			layout: { component: Shell, props: ({ locals }) => ({ name: locals.session.user.name }) },
			props: ({ locals }) => ({ user: locals.session.user }),
			render: ({ user }) => <h1>{user.name}</h1>,
		});
		const renderDashboard = async (testRenderer: TestReactRenderer) => {
			testRenderer.importedPageFileOverride = { default: Dashboard } as EcoPageFile;
			const result = await testRenderer.execute({
				file: pageFilePath,
				params: {},
				query: {},
				request: new Request('http://localhost/dashboard'),
				locals: { session: { token: SECRET_TOKEN, user: { id: 'u1', name: 'Ada' } } },
			});
			return await new Response(result.body as BodyInit).text();
		};
		const readPageData = (html: string): Record<string, unknown> => {
			const json = html.match(
				/<script id="__ECO_PAGE_DATA__" type="application\/json">([\s\S]*?)<\/script>/,
			)?.[1];
			expect(json).toBeDefined();
			return JSON.parse(json ?? '{}');
		};

		it('puts only props, Params, Query and tiers in the router envelope, never locals', async () => {
			const testRenderer = createRenderer({ routerAdapter: mockRouterAdapter });
			testRenderer.htmlTemplate = NonReactHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;
			vi.spyOn(testRenderer.pagePayloadService, 'resolvePageModuleUrl').mockReturnValue('/assets/dashboard.js');

			const html = await renderDashboard(testRenderer);
			const envelope = readPageData(html);

			expect(html).toContain('<h1>Ada</h1>');
			expect(html).not.toContain(SECRET_TOKEN);
			expect(Object.keys(envelope).sort()).toEqual(['moduleUrl', 'props', 'schemaVersion', 'tiers']);
			expect(envelope.props).toEqual({ user: { id: 'u1', name: 'Ada' }, params: {}, query: {} });
			expect(envelope.tiers).toEqual([{ name: 'Ada' }]);
		});

		it('puts only props, Params, Query and tiers in the envelope of a Page without a router, never locals', async () => {
			const testRenderer = createRenderer({ forceBrowserGraph: true });
			vi.spyOn(testRenderer.hydrationAssetService, 'createPageBrowserGraphDependencies').mockResolvedValue([]);
			vi.spyOn(testRenderer.pagePayloadService, 'resolvePageModuleUrl').mockReturnValue('/assets/dashboard.js');

			const html = await renderDashboard(testRenderer);
			const payload = readPageData(html);

			expect(html).toContain('<h1>Ada</h1>');
			expect(html).not.toContain(SECRET_TOKEN);
			expect(payload).toEqual({
				schemaVersion: 2,
				moduleUrl: '/assets/dashboard.js',
				props: { user: { id: 'u1', name: 'Ada' }, params: {}, query: {} },
				tiers: [{ name: 'Ada' }],
			});
		});
	});

	it('should resolve deferred cross-integration layout components in render', async () => {
		const deferredPlugin = createDeferredIntegrationPlugin();
		const config = await createTestAppConfig({
			distDir: testDir,
			integrations: [deferredPlugin],
		});

		const testRenderer = new TestReactRenderer({
			appConfig: config,
			assetResolver: createAssetProcessingServiceMock() as any,
			resolvedIntegrationDependencies: [],
		});
		testRenderer.htmlTemplate = NonReactHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;

		const DeferredWidget = eco.component<{}, string>({
			identity: {
				id: 'deferred-widget',
				file: `${Config.rootDir}/components/deferred-widget.deferred.tsx`,
				integration: 'deferred',
			},
			integration: 'deferred',
			render: () => '<button data-testid="deferred-widget">Deferred widget</button>',
		});

		const NonReactLayout = (({ children }: { children: string }) =>
			`<main class="layout">${children}${DeferredWidget({})}</main>`) as EcoComponent<{ children: string }>;
		NonReactLayout.config = {
			integration: 'html-pages',
			identity: {
				id: 'non-react-layout',
				file: `${Config.rootDir}/layouts/non-react-layout.tsx`,
				integration: 'html-pages',
			},
			dependencies: {
				components: [DeferredWidget],
			},
		};

		const body = await testRenderer.render({
			params: {},
			query: {},
			props: {},
			resolvedDependencies: [],
			file: pageFilePath,
			metadata: {
				title: 'Test Page',
				description: 'Test Description',
			},
			dependencies: {
				scripts: [],
				stylesheets: [],
			},
			Page,
			Layout: NonReactLayout,
			HtmlTemplate: NonReactHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps, JSX.Element>,
			pageProps: {},
		});

		const text = await new Response(body as BodyInit).text();
		expect(text).toContain('<button data-testid="deferred-widget">Deferred widget</button>');
	});

	describe('renderExplicitView', () => {
		it('should stamp router-backed documents with an explicit owner marker', async () => {
			const testRenderer = createRenderer({ routerAdapter: mockRouterAdapter });
			const MockView = ((props: { title: string }) => <h1>{props.title}</h1>) as unknown as EcoComponent<{
				title: string;
			}>;

			const response = await testRenderer.renderExplicitView(MockView, { title: 'Marked' }, {});
			const body = await response.text();

			expect(body).toContain(`<html lang="en" ${ECO_DOCUMENT_OWNER_ATTRIBUTE}="react-router">`);
		});

		it('should emit canonical page data for router-backed views inside non-react html templates', async () => {
			const testRenderer = createRenderer({ routerAdapter: mockRouterAdapter });
			testRenderer.htmlTemplate = NonReactHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;
			const MockView = ((props: { title: string }) => <h1>{props.title}</h1>) as unknown as EcoComponent<{
				title: string;
			}>;

			const response = await testRenderer.renderExplicitView(MockView, { title: 'Hello React' }, {});
			const body = await response.text();

			expect(body).toContain('<script id="__ECO_PAGE_DATA__" type="application/json">');
			expect(body).toContain('<h1>Hello React</h1>');
		});

		it('should emit hydration assets for full view rendering through the shared page browser graph path', async () => {
			const testRenderer = createRenderer();
			const MockView = ((props: { title: string }) => <h1>{props.title}</h1>) as unknown as EcoComponent<{
				title: string;
			}>;
			MockView.config = {
				identity: {
					id: 'mock-view',
					file: pageFilePath,
					integration: 'react',
					defaultPage: true,
				},
			};

			testRenderer.importedPageFileOverride = {
				default: Page,
				config: {},
			} as EcoPageFile;
			testRenderer.shouldHydratePageOverride = true;
			testRenderer.isMdxFileOverride = false;
			testRenderer.pageBrowserGraphOverride = {
				entryAssets: [
					{
						kind: 'script',
						srcUrl: '/assets/react-hydration.js',
						position: 'body',
						attributes: { type: 'module' },
					},
					{ kind: 'script', srcUrl: '/assets/page.js', packageRole: 'page-module' },
				] as ProcessedAsset[],
				chunkAssets: [
					{
						kind: 'script',
						srcUrl: '/assets/react-hydration.chunk.js',
						position: 'body',
						packageRole: 'dynamic-chunk',
					},
				] as ProcessedAsset[],
			};

			const response = await testRenderer.renderExplicitView(MockView, { title: 'Hello React' }, {});
			const body = await response.text();

			expect(body).toContain('/assets/react-hydration.js');
			expect(body).not.toContain('/assets/react-hydration.chunk.js');
		});

		it('should resolve deferred foreign boundaries in partial views through explicit component rendering', async () => {
			const deferredPlugin = createDeferredIntegrationPlugin();
			const config = await createTestAppConfig({
				distDir: testDir,
				integrations: [deferredPlugin],
			});

			const testRenderer = new ReactRenderer({
				appConfig: config,
				assetResolver: createAssetProcessingServiceMock() as any,
				resolvedIntegrationDependencies: [],
			});

			const DeferredWidget = eco.component<{}, string>({
				identity: {
					id: 'deferred-widget-partial',
					file: `${Config.rootDir}/components/deferred-widget-partial.deferred.tsx`,
					integration: 'deferred',
				},
				integration: 'deferred',
				render: () => '<button data-testid="deferred-widget">Deferred widget</button>',
			});

			const View = eco.component<{ content: string }, JSX.Element>({
				integration: 'react',
				dependencies: {
					components: [DeferredWidget],
				},
				render: ({ content }) => (
					<section>
						{content}
						{DeferredWidget({}) as unknown as React.ReactNode}
					</section>
				),
			});

			const response = await testRenderer.renderExplicitView(View, { content: 'Partial' }, { partial: true });
			const body = await response.text();

			expect(body).toContain('<button data-testid="deferred-widget">Deferred widget</button>');
			expect(body).toContain('<section>Partial');
		});

		it('should render full views through explicit component boundaries for non-react layouts', async () => {
			const deferredPlugin = createDeferredIntegrationPlugin();
			const config = await createTestAppConfig({
				distDir: testDir,
				integrations: [deferredPlugin],
			});

			const testRenderer = new TestReactRenderer({
				appConfig: config,
				assetResolver: createAssetProcessingServiceMock() as any,
				resolvedIntegrationDependencies: [],
			});
			testRenderer.htmlTemplate = NonReactHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;

			const DeferredWidget = eco.component<{}, string>({
				identity: {
					id: 'deferred-widget-view',
					file: `${Config.rootDir}/components/deferred-widget-view.deferred.tsx`,
					integration: 'deferred',
				},
				integration: 'deferred',
				render: () => '<button data-testid="deferred-widget">Deferred widget</button>',
			});

			const NonReactLayout = (({ children }: { children: string }) =>
				`<main class="layout">${children}${DeferredWidget({})}</main>`) as EcoComponent<{ children: string }>;
			NonReactLayout.config = {
				integration: 'html-pages',
				identity: {
					id: 'non-react-layout',
					file: `${Config.rootDir}/layouts/non-react-layout.tsx`,
					integration: 'html-pages',
				},
				dependencies: {
					components: [DeferredWidget],
				},
			};

			const View = ((props: { message: string }) => <p>{props.message}</p>) as unknown as EcoComponent<{
				message: string;
			}>;
			View.config = { layouts: [NonReactLayout] };

			const response = await testRenderer.renderExplicitView(View, { message: 'With Layout' }, {});
			const body = await response.text();

			expect(body).toContain('<button data-testid="deferred-widget">Deferred widget</button>');
			expect(body).toContain('<p>With Layout</p>');
		});
	});

	describe('page importing', () => {
		it('routes MDX and TSX page imports through the core page module loader and normalizes config onto the page component', async () => {
			const testRenderer = new ImportTestReactRenderer({
				appConfig: Config,
				assetResolver: asAssetProcessingService(createAssetProcessingServiceMock()),
				resolvedIntegrationDependencies: [],
			});
			const pageComponent = (() => null) as unknown as typeof Page;
			const mdxConfig: EcoComponentConfig = { integration: 'react' };
			const mdxPageModule: EcoPageFile & { config?: EcoComponentConfig } = {
				default: pageComponent,
				config: mdxConfig,
			};
			const baseImporter = testRenderer
				.spyOnPageLoader()
				.mockResolvedValueOnce(mdxPageModule)
				.mockResolvedValueOnce({ default: Page });

			const mdxModule = await testRenderer.importForTest('/tmp/page.mdx');
			const tsxModule = await testRenderer.importForTest('/tmp/page.tsx');

			expect(baseImporter.mock.calls.map(([file]) => file)).toEqual(['/tmp/page.mdx', '/tmp/page.tsx']);
			expect(mdxModule.default).toBe(pageComponent);
			expect((mdxModule.default as typeof pageComponent).config).toBe(mdxConfig);
			expect(tsxModule.default).toBe(Page);
		});

		it.each([
			['middleware', 'as an export', { middleware: [() => undefined] }],
			['middleware', 'on its config', { config: { middleware: [() => undefined] } }],
			['stream', 'as an export', { stream: true }],
			['cache, stream', 'on its config', { config: { cache: 'dynamic', stream: true } }],
		])('fails for an MDX Page that declares %s %s', async (option, _where, declared) => {
			const testRenderer = createRenderer({ mdxExtensions: ['.mdx'] });
			vi.spyOn(testRenderer['pageModuleLoaderService'], 'importPageFile').mockResolvedValue({
				default: () => 'secret',
				...declared,
			} as unknown as EcoPageFile);

			await expect(testRenderer.loadPageModule('/tmp/page.mdx')).rejects.toThrow(
				`/tmp/page.mdx declares ${option} outside eco.page()`,
			);
		});
	});
});

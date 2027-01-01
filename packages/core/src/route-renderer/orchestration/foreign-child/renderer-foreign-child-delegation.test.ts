import { describe, expect, it, vi } from 'vitest';
import { eco } from '../../../eco/eco.ts';
import type {
	BaseIntegrationContext,
	ComponentRenderInput,
	EcoComponent,
	HtmlTemplateProps,
} from '../../../types/contracts.ts';
import { runWithComponentRenderContext } from '../../../eco/component-render-context.ts';
import { createTriggerRoot, wrapMarkup } from '../../../eco/lazy-trigger-root.ts';
import { IntegrationRenderer } from '../integration-renderer.ts';
import { StringMarkupRenderer } from '../string-markup-renderer.ts';
import {
	TestIntegrationRenderer,
	createMockAppConfig,
	createMockIntegrationPlugin,
	testAppConfig,
	testAssetService,
} from '../integration-renderer.test-fixtures.ts';

describe('renderer foreign-child delegation', () => {
	it.each([
		['leaves an Island Host', { 'data-eco-island': '', 'data-eco-component-id': 'inner' }, false],
		['leaves an Island Host inside a lazy trigger wrapper', { 'data-eco-island': '' }, true],
		['stamps an element that is no Island Host', undefined, false],
	])(
		'%s when a scripted Component renders only a Foreign Child that places it',
		async (_name, rootAttributes, isWrapped) => {
			const owner = {
				name: 'lit',
				renderComponentWithForeignChildren: async () => ({
					html: '<button></button>',
					integrationName: 'lit',
					rootAttributes,
				}),
			} as unknown as IntegrationRenderer;
			const renderer = new TestIntegrationRenderer({
				appConfig: createMockAppConfig({
					integrations: [createMockIntegrationPlugin({ name: 'lit', getRenderer: () => owner })],
				}),
				assetResolver: testAssetService,
			});
			const identity = (id: string) => ({ id, file: `/app/components/${id}.tsx`, integration: 'test-renderer' });
			const Child = eco.component<{}, string>({
				identity: identity('child'),
				integration: 'lit',
				render: () => '<button></button>',
			});
			const Wrapper = eco.component<{}, string>({
				identity: identity('wrapper'),
				dependencies: { components: [Child], scripts: ['./wrapper.script.ts'] },
				render: () => {
					const child = Child({});
					return isWrapped
						? wrapMarkup(child, createTriggerRoot('eco-trigger-1', '/app/components/nested.tsx'))
						: child;
				},
			});

			const result = await renderer.renderComponentWithForeignChildren({
				component: Wrapper as EcoComponent<Record<string, unknown>>,
				props: {},
				integrationContext: { componentInstanceId: 'host_n_1' },
			});

			expect(result.rootAttributes?.['data-eco-component-id']).toBe(rootAttributes ? undefined : 'host_n_1');
		},
	);

	it.each([
		['an Island Host', '<button data-eco-island=""></button>', (children: string) => children],
		[
			'an Island Host, around which it puts a lazy trigger wrapper',
			'<button data-eco-island=""></button>',
			(children: string) =>
				wrapMarkup(children, createTriggerRoot('eco-trigger-1', '/app/components/nested.tsx')),
		],
		[
			'an Island Host, on which its lazy trigger is already placed',
			'<button data-eco-island=""></button>',
			(children: string) => children.replace('<button', '<button data-eco-trigger="eco-trigger-1"'),
		],
	])('does not stamp a scripted Component that renders only its children, %s', async (_name, children, around) => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		const Wrapper = eco.component<{ children?: string }, string>({
			identity: { id: 'wrapper', file: '/app/components/wrapper.tsx', integration: 'test-renderer' },
			dependencies: { scripts: ['./wrapper.script.ts'] },
			render: ({ children }) => around(children as string),
		});

		const result = await renderer.renderComponentWithForeignChildren({
			component: Wrapper as EcoComponent<Record<string, unknown>>,
			props: {},
			children,
			integrationContext: { componentInstanceId: 'host_n_2' },
		});

		expect(result.rootAttributes).toBeUndefined();
	});

	it.each([
		['returns a child element that is no Island Host', '<div></div>', (children: string) => children],
		[
			'puts an element of its own around an Island Host',
			'<button data-eco-island=""></button>',
			(children: string) => `<section>${children}</section>`,
		],
	])('stamps a scripted Component that %s', async (_name, children, around) => {
		const renderer = new TestIntegrationRenderer({ appConfig: testAppConfig, assetResolver: testAssetService });
		const Wrapper = eco.component<{ children?: string }, string>({
			identity: { id: 'section', file: '/app/components/section.tsx', integration: 'test-renderer' },
			dependencies: { scripts: ['./section.script.ts'] },
			render: ({ children }) => around(children as string),
		});

		const result = await renderer.renderComponentWithForeignChildren({
			component: Wrapper as EcoComponent<Record<string, unknown>>,
			props: {},
			children,
			integrationContext: { componentInstanceId: 'host_n_2' },
		});

		expect(result.rootAttributes?.['data-eco-component-id']).toBe('host_n_2');
	});

	it('returns the owning renderer component result directly', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});

		renderer.MockComponentRenderResult = {
			html: '<main data-root="true">Hello</main>',
			integrationName: 'test-renderer',
			rootAttributes: { 'data-eco-component-id': 'root-1' },
		};

		const result = await renderer.renderComponentWithForeignChildren({
			component: (() => '<main>Hello</main>') as EcoComponent<Record<string, unknown>>,
			props: {},
		});

		expect(result).toEqual({
			html: '<main data-root="true">Hello</main>',
			rootAttributes: { 'data-eco-component-id': 'root-1' },
			integrationName: 'test-renderer',
		});
	});

	it('should delegate foreign component boundaries through the shared execution seam', async () => {
		const foreignRenderer = {
			name: 'lit',
			renderComponentWithForeignChildren: vi.fn(async () => ({
				html: '<aside>Owned by foreign renderer</aside>',
				integrationName: 'lit',
			})),
		} as unknown as IntegrationRenderer;

		const getRenderer = vi.fn(() => foreignRenderer);
		const setup = vi.fn(async () => {});
		const renderer = new TestIntegrationRenderer({
			appConfig: createMockAppConfig({
				integrations: [
					createMockIntegrationPlugin({
						name: 'lit',
						getRenderer,
						setup,
					}),
				],
			}),
			assetResolver: testAssetService,
		});
		renderer.name = 'kitajs';

		const ForeignComponent = (() => '<aside>Foreign</aside>') as EcoComponent<Record<string, unknown>>;
		ForeignComponent.config = {
			integration: 'lit',
			identity: {
				id: 'foreign-component',
				file: '/app/components/foreign-component.tsx',
				integration: 'kitajs',
			},
		};

		const rendererCache = new Map<string, IntegrationRenderer<any>>();
		const result = await renderer.renderComponentWithForeignChildren({
			component: ForeignComponent,
			props: { label: 'foreign' },
			integrationContext: { rendererCache },
		});

		expect(result).toEqual(
			expect.objectContaining({
				html: '<aside>Owned by foreign renderer</aside>',
				integrationName: 'lit',
			}),
		);
		expect(setup).toHaveBeenCalledTimes(1);
		expect(getRenderer).toHaveBeenCalledTimes(1);
		expect(foreignRenderer.renderComponentWithForeignChildren).toHaveBeenCalledTimes(1);
	});

	it('should preserve shared integration context fields when delegating to the owning renderer', async () => {
		const foreignRenderer = {
			renderComponentWithForeignChildren: vi.fn(async (input: ComponentRenderInput) => ({
				html: `<aside>${String(
					(input.integrationContext as BaseIntegrationContext | undefined)?.componentInstanceId ?? 'missing',
				)}</aside>`,
				integrationName: 'foreign-renderer',
			})),
		} as unknown as IntegrationRenderer;
		const getRenderer = vi.fn(() => foreignRenderer);

		const renderer = new TestIntegrationRenderer({
			appConfig: createMockAppConfig({
				integrations: [
					createMockIntegrationPlugin({
						name: 'foreign-renderer',
						getRenderer,
					}),
				],
			}),
			assetResolver: testAssetService,
		});

		const ForeignComponent = (() => '<aside>Foreign</aside>') as EcoComponent<Record<string, unknown>>;
		ForeignComponent.config = {
			integration: 'foreign-renderer',
			identity: {
				id: 'foreign-component',
				file: '/app/components/foreign-component.tsx',
				integration: 'foreign-renderer',
			},
		};

		await renderer.renderComponentWithForeignChildren({
			component: ForeignComponent,
			props: { label: 'foreign' },
			integrationContext: {
				componentInstanceId: 'host-1',
			} satisfies BaseIntegrationContext,
		});

		expect(foreignRenderer.renderComponentWithForeignChildren).toHaveBeenCalledWith(
			expect.objectContaining({
				integrationContext: expect.objectContaining({
					componentInstanceId: 'host-1',
					rendererCache: expect.any(Map),
				}),
			}),
		);
	});

	it('should fall back to local rendering when the resolved owner renderer is the current renderer', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: createMockAppConfig({
				integrations: [
					createMockIntegrationPlugin({
						name: 'foreign-renderer',
						getRenderer: () => renderer,
					}),
				],
			}),
			assetResolver: testAssetService,
		});
		renderer.MockComponentRenderResult = {
			html: '<aside>Local renderer</aside>',
			integrationName: 'test-renderer',
		};

		const ForeignComponent = (() => '<aside>Foreign</aside>') as EcoComponent<Record<string, unknown>>;
		ForeignComponent.config = {
			integration: 'foreign-renderer',
			identity: {
				id: 'foreign-component',
				file: '/app/components/foreign-component.tsx',
				integration: 'foreign-renderer',
			},
		};

		const rendererCache = new Map<string, IntegrationRenderer<any>>();
		const result = await renderer.renderComponentWithForeignChildren({
			component: ForeignComponent,
			props: { label: 'foreign' },
			integrationContext: { rendererCache },
		});

		expect(result.html).toBe('<aside>Local renderer</aside>');
	});

	it('renders same-integration leaf components under their own integration context', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});

		const LeafComponent = eco.component<{}, string>({
			integration: 'test-renderer',
			render: () => '<section>Leaf Render</section>',
		});

		const result = await runWithComponentRenderContext(
			{
				currentIntegration: 'foreign-renderer',
			},
			async () =>
				renderer.renderComponentWithForeignChildren({
					component: LeafComponent,
					props: {},
				}),
		);

		expect(result.value.html).toBe('<section>Leaf Render</section>');
		expect(renderer.ForeignChildRuntimeCreationCount).toBe(0);
	});

	it('renders a partial view that has no foreign children', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: testAppConfig,
			assetResolver: testAssetService,
		});
		const View = (() => '<section>Inline</section>') as EcoComponent<Record<string, unknown>>;
		View.config = {
			integration: 'test-renderer',
			identity: {
				id: 'inline-view',
				file: '/app/components/inline-view.ts',
				integration: 'test-renderer',
			},
		};

		const response = await renderer.renderExplicitView(View, {}, { partial: true });

		expect(await response.text()).toBe('<section>Inline</section>');
		expect(renderer.ForeignChildRuntimeCreationCount).toBe(0);
	});

	it('returns the view render result for a partial view that declares a foreign child', async () => {
		const renderer = new TestIntegrationRenderer({
			appConfig: createMockAppConfig({
				integrations: [
					createMockIntegrationPlugin({
						name: 'react',
						getRenderer: () => ({ name: 'react' }),
					}),
				],
			}),
			assetResolver: testAssetService,
		});
		const ForeignChild = (() => '<span>Foreign</span>') as EcoComponent<Record<string, unknown>>;
		ForeignChild.config = {
			integration: 'react',
			identity: {
				id: 'foreign-child',
				file: '/app/components/foreign-child.tsx',
				integration: 'react',
			},
		};

		const View = (() => '<section>Foreign Subtree</section>') as EcoComponent<Record<string, unknown>>;
		View.config = {
			integration: 'test-renderer',
			identity: {
				id: 'foreign-subtree-view',
				file: '/app/components/foreign-subtree-view.ts',
				integration: 'test-renderer',
			},
			dependencies: { components: [ForeignChild] },
		};
		renderer.MockComponentRenderResult = {
			html: '<section data-rendered="view">Foreign Subtree</section>',
			integrationName: 'test-renderer',
		};

		const response = await renderer.renderExplicitView(View, {}, { partial: true });

		expect(await response.text()).toBe('<section data-rendered="view">Foreign Subtree</section>');
		expect(renderer.ForeignChildRuntimeCreationCount).toBe(1);
	});

	it('hands off a partial view foreign child after an unrelated route render', async () => {
		const reactRenderer = {
			name: 'react',
			renderComponentWithForeignChildren: vi.fn(async () => ({
				html: '<button data-react-owner="react">1</button>',
				integrationName: 'react',
			})),
		} as unknown as IntegrationRenderer;
		const getRenderer = vi.fn(() => reactRenderer);
		const renderer = new TestIntegrationRenderer({
			appConfig: createMockAppConfig({
				integrations: [
					createMockIntegrationPlugin({
						name: 'react',
						getRenderer,
					}),
				],
			}),
			assetResolver: testAssetService,
		});
		const Home = (() => '<p>Home</p>') as EcoComponent<Record<string, unknown>>;
		Home.config = {
			integration: 'test-renderer',
			identity: { id: 'home', file: '/app/pages/home.ts', integration: 'test-renderer', defaultPage: true },
		};
		const HtmlTemplate = (() => '<html><body></body></html>') as EcoComponent<HtmlTemplateProps>;
		HtmlTemplate.config = {
			integration: 'test-renderer',
			identity: { id: 'html', file: '/app/includes/html.ts', integration: 'test-renderer' },
		};
		renderer.PageModule = { default: Home };
		renderer.HtmlTemplate = HtmlTemplate;

		await renderer.execute({ file: '/app/pages/home.ts', params: {}, query: {} });

		const ForeignChild = (() => '<button>local</button>') as EcoComponent<Record<string, unknown>>;
		ForeignChild.config = {
			integration: 'react',
			identity: { id: 'counter', file: '/app/components/counter.tsx', integration: 'react' },
		};

		const response = await renderer.renderExplicitView(ForeignChild, {}, { partial: true });

		expect(await response.text()).toBe('<button data-react-owner="react">1</button>');
		expect(reactRenderer.renderComponentWithForeignChildren).toHaveBeenCalledWith(
			expect.objectContaining({ component: ForeignChild }),
		);
	});

	it('reuses one foreign renderer instance across shared view shell composition', async () => {
		const renderForeignComponent = vi.fn(async (input: ComponentRenderInput) => {
			const componentId = input.component.config?.identity?.id;

			if (componentId === 'foreign-html-template') {
				return {
					html: `<html><body>${String(input.children ?? '')}</body></html>`,
					integrationName: 'foreign-renderer',
				};
			}

			if (componentId === 'foreign-layout') {
				return {
					html: `<main>${String(input.children ?? '')}</main>`,
					integrationName: 'foreign-renderer',
				};
			}

			return {
				html: '<section>Foreign View</section>',
				integrationName: 'foreign-renderer',
			};
		});
		const foreignRenderer = {
			renderComponentWithForeignChildren: renderForeignComponent,
		} as unknown as IntegrationRenderer;

		const getRenderer = vi.fn(() => foreignRenderer);
		const appConfig = createMockAppConfig({
			integrations: [
				createMockIntegrationPlugin({
					name: 'foreign-renderer',
					getRenderer,
				}),
			],
		});

		const renderer = new (class extends StringMarkupRenderer {
			name = 'test-renderer';
			HtmlTemplate: EcoComponent<HtmlTemplateProps> | null = null;

			protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
				if (!this.HtmlTemplate) {
					throw new Error('Mock HTML template not set');
				}
				return this.HtmlTemplate;
			}

			protected override async resolveDependencies(): Promise<[]> {
				return [];
			}
		})({
			appConfig,
			assetResolver: testAssetService,
		});

		const Layout = (() => '<main />') as EcoComponent<Record<string, unknown>>;
		Layout.config = {
			integration: 'foreign-renderer',
			identity: {
				id: 'foreign-layout',
				file: '/app/components/foreign-layout.ts',
				integration: 'foreign-renderer',
			},
		};

		const View = (() => '<section>Foreign View</section>') as EcoComponent<Record<string, unknown>>;
		View.config = {
			integration: 'foreign-renderer',
			identity: {
				id: 'foreign-view',
				file: '/app/components/foreign-view.ts',
				integration: 'foreign-renderer',
			},
			layouts: [Layout],
		};

		renderer.HtmlTemplate = (() => '<html><body></body></html>') as EcoComponent<HtmlTemplateProps>;
		renderer.HtmlTemplate.config = {
			integration: 'foreign-renderer',
			identity: {
				id: 'foreign-html-template',
				file: '/app/components/foreign-html-template.ts',
				integration: 'foreign-renderer',
			},
		};

		const response = await renderer.renderExplicitView(View, {}, {});

		expect(await response.text()).toContain('<main><section>Foreign View</section></main>');
		const renderedIds = renderForeignComponent.mock.calls.map((call) => call[0].component.config?.identity?.id);
		expect(renderedIds.filter((id) => id === 'foreign-html-template')).toHaveLength(1);
		expect(renderedIds.filter((id) => id === 'foreign-layout')).toHaveLength(1);
		expect(renderedIds.filter((id) => id === 'foreign-view')).toHaveLength(1);
	});
});

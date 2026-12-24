import { describe, expect, it, vi } from 'vitest';
import { eco, type EcoComponent, type EcoPageFile, type EcoPagesElement, type HtmlTemplateProps } from '@ecopages/core';
import type { ProcessedAsset } from '@ecopages/core/integration';
import { createStringMarkupIntegration, createTestAppConfig } from '@ecopages/testing';
import { createStringMarkupContractFactories, describeRendererContract } from '@ecopages/testing/renderer-contract';
import { AssetProcessingService } from '@ecopages/core/integration/build';
import type { PageBrowserGraphContributionContext } from '@ecopages/core/integration';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import {
	RENDER_TIME_LIMIT_MS,
	RenderTimeLimitError,
} from '../../../../core/src/route-renderer/orchestration/streaming/render-lifetime.ts';
import { MDXRenderer } from '../mdx-renderer.ts';

const Config = await createTestAppConfig();

function createTestAssetProcessingService(appConfig: typeof Config): AssetProcessingService {
	const service = new AssetProcessingService(appConfig);
	vi.spyOn(service, 'processDependencies').mockResolvedValue([]);
	return service;
}

const HtmlTemplate: EcoComponent<HtmlTemplateProps> = async ({ children }) => {
	return `<html><body>${children}</body></html>`;
};

class TestMdxRenderer extends MDXRenderer {
	htmlTemplate: EcoComponent<HtmlTemplateProps> = HtmlTemplate;

	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return this.htmlTemplate;
	}
}

const renderer = new MDXRenderer({
	appConfig: Config,
	assetResolver: createTestAssetProcessingService(Config),
	resolvedIntegrationDependencies: [],
});

describeRendererContract({
	name: 'MDX',
	errorPrefix: 'Error rendering page',
	viewFile: `${Config.rootDir}/pages/contract.mdx`,
	...createStringMarkupContractFactories('MDX'),
	async createRenderer({ integrations, processDependencies }) {
		const testRenderer = new TestMdxRenderer({
			appConfig: await createTestAppConfig({ integrations }),
			assetResolver: { processDependencies } as never,
			resolvedIntegrationDependencies: [],
		});
		testRenderer.htmlTemplate = (async ({ children, metadata }) =>
			`<html><head><title>${metadata.title}</title></head><body>${children}</body></html>`) as EcoComponent<HtmlTemplateProps>;
		return testRenderer;
	},
});

class ImportTestMdxRenderer extends MDXRenderer {
	public normalizeForTest(module: EcoPageFile) {
		return this.normalizeImportedPageFile('/tmp/page.mdx', module as never);
	}
}

class BrowserGraphTestMdxRenderer extends MDXRenderer {
	public resolvedComponents: Array<EcoComponent | Partial<EcoComponent>> = [];
	public resolvedAssets: ProcessedAsset[] = [];

	public collectForTest(context: PageBrowserGraphContributionContext) {
		return this.collectPageBrowserGraphContribution(context);
	}

	protected override async processComponentDependencies(
		components: Array<EcoComponent | Partial<EcoComponent>>,
	): Promise<ProcessedAsset[]> {
		this.resolvedComponents = components;
		return this.resolvedAssets;
	}
}

describe('MDXRenderer', () => {
	describe('page importing', () => {
		it('normalizes imported MDX modules without overriding the base import path', () => {
			const testRenderer = new ImportTestMdxRenderer({
				appConfig: Config,
				assetResolver: createTestAssetProcessingService(Config),
				resolvedIntegrationDependencies: [],
			});
			const Layout = (async ({ children }: { children: EcoPagesElement }) => children) as EcoComponent<{
				children: EcoPagesElement;
			}>;
			const Page = (async () => '<article>content</article>') as unknown as EcoComponent;
			const config = { layouts: [Layout] } as never;

			const result = testRenderer.normalizeForTest({
				default: Page,
				config,
				getMetadata: async () => ({
					title: 'Hello',
					description: 'Hello',
				}),
			} as never) as EcoPageFile;

			expect(result.default).toBe(Page);
			expect(result).not.toHaveProperty('layout');
			expect((result.default as typeof Page).config).toBe(config);
		});

		it.each([
			['middleware', 'as an export', { middleware: [() => undefined] }],
			['middleware', 'on its config', { config: { middleware: [() => undefined] } }],
			['stream', 'as an export', { stream: true }],
			['cache, stream', 'on its config', { config: { cache: 'dynamic', stream: true } }],
		])('fails for an MDX Page that declares %s %s', async (option, _where, declared) => {
			const testRenderer = new MDXRenderer({
				appConfig: Config,
				assetResolver: createTestAssetProcessingService(Config),
				resolvedIntegrationDependencies: [],
			});
			vi.spyOn(testRenderer['pageModuleLoaderService'], 'importPageFile').mockResolvedValue({
				default: () => 'secret',
				...declared,
			} as unknown as EcoPageFile);

			await expect(testRenderer.loadPageModule('/tmp/page.mdx')).rejects.toThrow(
				`/tmp/page.mdx declares ${option} outside eco.page()`,
			);
		});
	});

	describe('layout stack', () => {
		it('renders every layout of a config.layout array, outer around inner', async () => {
			const testRenderer = new TestMdxRenderer({
				appConfig: Config,
				assetResolver: createTestAssetProcessingService(Config),
				resolvedIntegrationDependencies: [],
			});
			const Outer = (async ({ children }: { children: EcoPagesElement }) =>
				`<div data-layout="outer">${children}</div>`) as unknown as EcoComponent<{ children: EcoPagesElement }>;
			const Inner = (async ({ children }: { children: EcoPagesElement }) =>
				`<div data-layout="inner">${children}</div>`) as unknown as EcoComponent<{ children: EcoPagesElement }>;
			const Page = (async () => '<article>content</article>') as unknown as EcoComponent;
			const normalized = new ImportTestMdxRenderer({
				appConfig: Config,
				assetResolver: createTestAssetProcessingService(Config),
				resolvedIntegrationDependencies: [],
			}).normalizeForTest({
				default: Page,
				config: { layout: [Outer, Inner] },
				getMetadata: async () => ({ title: 'Hello', description: 'Hello' }),
			} as never);

			const result = await testRenderer.execute({
				file: `${Config.rootDir}/pages/post.mdx`,
				pageModule: normalized,
				params: {},
				query: {},
			} as never);

			const html = await new Response(result.body as BodyInit).text();
			expect(html).toContain(
				'<div data-layout="outer"><div data-layout="inner"><article>content</article></div></div>',
			);
		});
	});

	describe('children passed to a Foreign Child', () => {
		it.each([
			['an async component', () => Promise.resolve('<p>later</p>'), '<p>later</p>'],
			['several children', () => ['<p>first</p>', 2, [null, false, '<p>third</p>']], '<p>first</p>2<p>third</p>'],
			[
				'several children, one async',
				() => ['<p>first</p>', Promise.resolve('<p>later</p>')],
				'<p>first</p><p>later</p>',
			],
		])('arrive as markup for %s', async (_label, children, expected) => {
			const Card = eco.component({
				integration: 'other',
				identity: { id: 'card', file: `${Config.rootDir}/card.other.tsx`, integration: 'other' },
				render: ({ children }: { children?: string }) => `<article>${children}</article>`,
			}) as unknown as (props: { children: unknown }) => string | Promise<string>;
			const testRenderer = new TestMdxRenderer({
				appConfig: await createTestAppConfig({
					integrations: [createStringMarkupIntegration({ name: 'other', extensions: ['.other.tsx'] })],
				}),
				assetResolver: { processDependencies: async () => [] } as never,
				resolvedIntegrationDependencies: [],
			});
			const Page = Object.assign(async () => `<main>${await Card({ children: children() })}</main>`, {
				config: {
					identity: { id: 'post', file: `${Config.rootDir}/pages/post.mdx`, integration: 'MDX' },
					dependencies: { components: [Card] },
				},
			});

			const result = await testRenderer.execute({
				file: `${Config.rootDir}/pages/post.mdx`,
				pageModule: { default: Page },
				params: {},
				query: {},
			} as never);

			expect(await new Response(result.body as BodyInit).text()).toContain(
				`<main><article>${expected}</article></main>`,
			);
		});
	});

	describe('a render that waits for its content', () => {
		/** A component that never finishes, and a promise that settles once it runs. */
		const createPendingComponent = () => {
			const started = Promise.withResolvers<void>();
			const component = async () => {
				started.resolve();
				return new Promise<never>(() => {});
			};
			return { component, started: started.promise };
		};
		const createRenderer = () =>
			new TestMdxRenderer({
				appConfig: Config,
				assetResolver: createTestAssetProcessingService(Config),
				resolvedIntegrationDependencies: [],
			});

		it('fails at the time limit', async () => {
			vi.useFakeTimers();
			vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
			const file = `${Config.rootDir}/pages/post.mdx`;
			const { component, started } = createPendingComponent();
			const Page = Object.assign(component, { config: { identity: { id: 'post', file, integration: 'MDX' } } });
			const rendering = createRenderer().execute({ file, pageModule: { default: Page } } as never);
			const failure = expect(rendering).rejects.toMatchObject({ cause: expect.any(RenderTimeLimitError) });

			await started;
			await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS + 1);
			vi.useRealTimers();

			await failure;
		});

		it('stops for a view when the client leaves', async () => {
			const client = new AbortController();
			const reason = new Error('client left');
			const { component: View, started } = createPendingComponent();
			const rendering = createRenderer().renderExplicitView(View as unknown as EcoComponent<object>, {}, {
				partial: true,
				viewFile: `${Config.rootDir}/views/note.mdx`,
				request: new Request('http://localhost/note', { signal: client.signal }),
			} as never);
			const failure = expect(rendering).rejects.toBe(reason);
			await started;

			client.abort(reason);

			await failure;
		});
	});

	describe('page browser graph contribution', () => {
		it('preserves page and imported MDX layout identities in dependency collection', async () => {
			const renderer = new BrowserGraphTestMdxRenderer({
				appConfig: Config,
				assetResolver: createTestAssetProcessingService(Config),
				resolvedIntegrationDependencies: [],
			});
			const Layout = (async ({ children }: { children: EcoPagesElement }) => children) as EcoComponent<{
				children: EcoPagesElement;
			}>;
			const layoutAsset = { kind: 'script', inline: false, srcUrl: '/assets/mdx-layout.js' } as ProcessedAsset;
			renderer.resolvedAssets = [layoutAsset];
			Layout.config = {
				identity: { id: 'imported-mdx-layout', file: `${Config.rootDir}/layouts/site.mdx`, integration: 'mdx' },
				dependencies: { scripts: ['./site.client.js'] },
			};
			const Page = (async () => '<article>content</article>') as unknown as EcoComponent;
			const pageConfig = {
				identity: {
					id: 'existing-page-identity',
					file: `${Config.rootDir}/pages/original.mdx`,
					integration: 'mdx',
				},
				dependencies: { scripts: ['./page.client.js'] },
				layouts: [Layout],
			};
			Page.config = pageConfig;

			const contribution = await renderer.collectForTest({
				file: `${Config.rootDir}/pages/post.mdx`,
				pageModule: { default: Page, config: pageConfig } as EcoPageFile,
			});

			expect(renderer.resolvedComponents.map((component) => component.config?.identity)).toEqual([
				{ id: 'imported-mdx-layout', file: `${Config.rootDir}/layouts/site.mdx`, integration: 'mdx' },
				{ id: 'existing-page-identity', file: `${Config.rootDir}/pages/original.mdx`, integration: 'mdx' },
			]);
			expect(contribution?.assets).toEqual([layoutAsset]);
		});
	});

	describe('render', () => {
		it('should render the page', async () => {
			const body = await renderer.render({
				params: {},
				query: {},
				props: {},
				file: 'file',
				resolvedDependencies: [],
				metadata: {
					title: 'Hello World',
					description: 'Hello World',
				},
				Page: async () => '<article>MDX Content</article>',
				HtmlTemplate,
			});

			expect(body).toContain('<!DOCTYPE html>');
			expect(body).toContain('<article>MDX Content</article>');
		});
	});
});

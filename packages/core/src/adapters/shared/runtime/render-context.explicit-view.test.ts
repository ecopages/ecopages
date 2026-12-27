import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testIntegration, type TestIntegrationPlugin } from '../../../__fixtures__/test-integration.ts';
import { createTestAppConfig } from '@ecopages/testing';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { REVALIDATE_HEADER } from '../../../page-cache/revalidate-header.ts';
import { StringMarkupRenderer } from '../../../route-renderer/orchestration/string-markup-renderer.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { AssetResolver } from '../../../assets/asset-processing-service/index.ts';
import type {
	EcoComponent,
	EcoFunctionComponent,
	EcoPageComponent,
	HtmlTemplateProps,
} from '../../../types/contracts.ts';
import { ExplicitStaticRouteMatcher } from '../http/explicit-static-route-matcher.ts';
import { createRenderContext } from './render-context.ts';

const HtmlTemplate: EcoComponent<HtmlTemplateProps> = async ({ children }) =>
	`<html><head></head><body>${children}</body></html>`;

class ExplicitViewTestRenderer extends StringMarkupRenderer {
	declare name: string;

	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return HtmlTemplate;
	}
}

describe('explicit views rendered through real renderers', () => {
	let rootDir = '';

	afterEach(() => {
		if (rootDir) {
			rmSync(rootDir, { recursive: true, force: true });
		}
	});

	async function createPlugin(): Promise<{ plugin: TestIntegrationPlugin; appConfig: EcoPagesAppConfig }> {
		rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'explicit-view-')));
		const appConfig = await createTestAppConfig({ rootDir, integrations: [] });
		const plugin = testIntegration({
			name: 'kitajs',
			extensions: ['.kita.tsx'],
			renderer: ExplicitViewTestRenderer,
		});
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });
		return { plugin, appConfig };
	}

	function createView(
		render: (props: Record<string, any>) => string,
		hooks: Partial<Pick<EcoPageComponent<any>, 'props' | 'metadata' | 'cache'>> = {},
	): EcoPageComponent<any> & EcoFunctionComponent<any, any> {
		const view = ((props: Record<string, any>) => render(props)) as EcoPageComponent<any> &
			EcoFunctionComponent<any, any>;
		view.config = {
			integration: 'kitajs',
			identity: { id: 'view', file: path.join(rootDir, 'src', 'views', 'view.kita.tsx'), integration: 'kitajs' },
		};
		Object.assign(view, hooks);
		return view;
	}

	it('gives the view the props the handler passed, params and query, and never the handler locals', async () => {
		const { plugin } = await createPlugin();
		const view = createView(
			(props) =>
				`<p>${props.user}|${props.params.slug}|${props.query.page}|${'locals' in props ? 'locals' : 'none'}</p>`,
		);
		const handler = {
			...createRenderContext({ integrations: [plugin] }),
			locals: { user: 'ada', token: 'secret' },
			params: { slug: 'intro' },
			request: new Request('http://localhost:3000/posts/intro?page=2'),
		};

		const html = await (await handler.render(view, { user: handler.locals.user })).text();

		expect(html).toContain('<p>ada|intro|2|none</p>');
		expect(html).not.toContain('secret');
	});

	it.each(['render', 'renderPartial'] as const)(
		'renders ctx.%s() with the nonce middleware set on the context, or the one in its options',
		async (method) => {
			const { plugin } = await createPlugin();
			const renderExplicitView = vi.fn(async (_view: unknown, _props: unknown, _context: { nonce?: string }) => {
				return new Response('view');
			});
			vi.spyOn(plugin, 'getRenderer').mockReturnValue({ renderExplicitView } as never);
			const handler = { ...createRenderContext({ integrations: [plugin] }), nonce: 'fromMiddleware' };
			const view = createView(() => 'view');

			await handler[method](view, {});
			await handler[method](view, {}, { nonce: 'fromOptions' });

			expect(renderExplicitView.mock.calls.map(([, , context]) => context.nonce)).toEqual([
				'fromMiddleware',
				'fromOptions',
			]);
		},
	);

	it('runs the view metadata with the render props, params and no hook props', async () => {
		const { plugin } = await createPlugin();
		const props = vi.fn(async () => ({ fromHook: true }));
		const metadata = vi.fn(async ({ props, params }: any) => ({
			title: `${props.title}-${params.slug}`,
			description: 'd',
		}));
		const view = createView(() => '<p>view</p>', { props, metadata });
		const handler = {
			...createRenderContext({ integrations: [plugin] }),
			params: { slug: 'intro' },
		};

		await handler.render(view, { title: 'Explicit' });

		expect(props).not.toHaveBeenCalled();
		expect(metadata).toHaveBeenCalledTimes(1);
		expect(metadata).toHaveBeenCalledWith(
			expect.objectContaining({ props: { title: 'Explicit' }, params: { slug: 'intro' } }),
		);
	});

	it('runs props and metadata once for an explicit static route', async () => {
		const { plugin, appConfig } = await createPlugin();
		const props = vi.fn(async ({ params }: any) => ({ title: params.slug }));
		const metadata = vi.fn(async ({ props }: any) => ({ title: String(props.title), description: 'd' }));
		const view = createView(({ title }) => `<p>${title}</p>`, { props, metadata });
		const matcher = new ExplicitStaticRouteMatcher({
			appConfig,
			routeRendererFactory: { getExplicitViewRenderer: () => plugin.getRenderer() as never },
			staticRoutes: [{ path: '/blog/[slug]', loader: async () => ({ default: view }) }],
		});

		const match = matcher.match(['blog', 'intro']);
		const html = await (await matcher.handleMatch(match!)).text();

		expect(html).toContain('<p>intro</p>');
		expect(props).toHaveBeenCalledTimes(1);
		expect(metadata).toHaveBeenCalledTimes(1);
	});

	it.each(['render', 'renderPartial'] as const)(
		'keeps the response of ctx.%s() out of caches unless the handler says otherwise',
		async (method) => {
			const { plugin } = await createPlugin();
			const handler = createRenderContext({ integrations: [plugin] });
			const view = createView(() => '<p>view</p>', { cache: 'static' });

			const response = await handler[method](view, {}, { headers: { 'X-Kind': 'report' } });
			expect(response.headers.get('Cache-Control')).toBe('no-store, must-revalidate');
			expect(response.headers.get('X-Kind')).toBe('report');

			const chosen = await handler[method](view, {}, { headers: { 'Cache-Control': 'private, max-age=60' } });
			expect(chosen.headers.get('Cache-Control')).toBe('private, max-age=60');
		},
	);

	it.each([
		['undeclared', undefined, undefined, 'public, max-age=0, must-revalidate', null],
		['static', 'static', undefined, 'public, max-age=0, must-revalidate', null],
		['timed', { revalidate: 60 }, undefined, 'public, max-age=0, s-maxage=60, must-revalidate', '60'],
		['dynamic', 'dynamic', undefined, 'no-store, must-revalidate', null],
		[
			'undeclared, in an app with a default',
			undefined,
			{ defaultStrategy: 'dynamic' },
			'no-store, must-revalidate',
			null,
		],
		['timed, in an app without a cache', { revalidate: 60 }, { enabled: false }, 'no-store, must-revalidate', null],
	] as const)(
		'sends the %s view of a static route with the headers of its Cache Strategy',
		async (_kind, cache, appCache, cacheControl, revalidate) => {
			const { plugin, appConfig } = await createPlugin();
			appConfig.cache = appCache;
			const view = createView(() => '<p>view</p>', cache === undefined ? {} : { cache });
			const matcher = new ExplicitStaticRouteMatcher({
				appConfig,
				routeRendererFactory: { getExplicitViewRenderer: () => plugin.getRenderer() as never },
				staticRoutes: [{ path: '/about', loader: async () => ({ default: view }) }],
			});

			const { headers } = await matcher.handleMatch(matcher.match(['about'])!);

			expect(headers.get('Cache-Control')).toBe(cacheControl);
			expect(headers.get(REVALIDATE_HEADER)).toBe(revalidate);
		},
	);

	it('renders every handler view of an Integration through one renderer', async () => {
		const { plugin } = await createPlugin();
		const createRenderer = vi.spyOn(plugin, 'createRenderer');
		const handler = createRenderContext({ integrations: [plugin] });
		const view = createView(({ n }) => `<p>${n}</p>`);

		for (let n = 0; n < 4; n += 1) {
			expect(await (await handler.render(view, { n })).text()).toContain(`<p>${n}</p>`);
		}
		expect(await (await handler.renderPartial(view, { n: 4 })).text()).toBe('<p>4</p>');

		expect(createRenderer).toHaveBeenCalledTimes(1);
	});

	it('leaves renderPartial output as a fragment when a browser build is loaded', async () => {
		const { plugin, appConfig } = await createPlugin();
		const build = { entries: [], browserOutputs: [], browserBuildId: 'published-build' };
		requireAppRuntime(appConfig).processedAssets.restore(build);
		const handler = createRenderContext({ integrations: [plugin] });
		const view = createView(() => '<p>Fragment</p>');

		expect(await (await handler.renderPartial(view, {})).text()).toBe('<p>Fragment</p>');
	});

	describe('asset preparation', () => {
		async function createStyledView() {
			const created = await createPlugin();
			const viewDir = path.join(rootDir, 'src', 'views');
			mkdirSync(viewDir, { recursive: true });
			writeFileSync(path.join(viewDir, 'view.css'), '.view { color: red; }');
			const view = createView(() => '<p class="view">view</p>');
			view.config = { ...view.config, dependencies: { stylesheets: ['./view.css'] } };
			const processDependencies = vi.spyOn(
				created.plugin['assetResolver'] as AssetResolver,
				'processDependencies',
			);
			return { ...created, view, processDependencies };
		}

		it('asks the asset service for the dependencies of a handler view once in production', async () => {
			vi.stubEnv('NODE_ENV', 'production');
			const { plugin, view, processDependencies } = await createStyledView();
			const handler = createRenderContext({ integrations: [plugin] });

			await handler.render(view, {});
			const callsForFirstRender = processDependencies.mock.calls.length;
			for (let render = 0; render < 4; render += 1) {
				expect(await (await handler.render(view, {})).text()).toContain('<p class="view">view</p>');
			}

			expect(callsForFirstRender).toBeGreaterThan(0);
			expect(processDependencies).toHaveBeenCalledTimes(callsForFirstRender);
		});

		it('asks again on every render outside production, where a source edit changes the assets', async () => {
			vi.stubEnv('NODE_ENV', 'development');
			const { plugin, view, processDependencies } = await createStyledView();
			const handler = createRenderContext({ integrations: [plugin] });

			await handler.render(view, {});
			const callsForFirstRender = processDependencies.mock.calls.length;
			await handler.render(view, {});

			expect(processDependencies.mock.calls.length).toBe(callsForFirstRender * 2);
		});

		it('serves the stylesheet of a handler view on every render in production', async () => {
			vi.stubEnv('NODE_ENV', 'production');
			const { plugin, view } = await createStyledView();
			const handler = createRenderContext({ integrations: [plugin] });

			const first = await (await handler.render(view, {})).text();
			let fifth = first;
			for (let render = 0; render < 4; render += 1) {
				fifth = await (await handler.render(view, {})).text();
			}

			expect(first).toMatch(/<link rel="stylesheet" href="[^"]+\.css"/);
			expect(fifth).toMatch(/<link rel="stylesheet" href="[^"]+\.css"/);
		});
	});

	it('keeps parallel renders on one integration separate', async () => {
		const { plugin } = await createPlugin();
		const handler = createRenderContext({ integrations: [plugin] });
		const first = createView(() => '<p>first</p>');
		const second = createView(() => '<p>second</p>');
		const renderer = plugin.getRenderer() as unknown as ExplicitViewTestRenderer;

		const [firstHtml, secondHtml, routeResult] = await Promise.all([
			handler.render(first, {}).then((response) => response.text()),
			handler.render(second, {}).then((response) => response.text()),
			renderer.execute({
				file: path.join(rootDir, 'src', 'pages', 'index.kita.tsx'),
				pageModule: { default: createView(() => '<p>route</p>') },
				params: {},
				query: {},
			}),
		]);

		expect(firstHtml).toContain('<p>first</p>');
		expect(firstHtml).not.toContain('second');
		expect(secondHtml).toContain('<p>second</p>');
		expect(secondHtml).not.toContain('first');
		expect(await new Response(routeResult.body as BodyInit).text()).toContain('<p>route</p>');
	});

	it('gives views without an identity file different route keys', async () => {
		const { plugin } = await createPlugin();
		const handler = createRenderContext({ integrations: [plugin] });
		const execute = vi.spyOn(ExplicitViewTestRenderer.prototype, 'execute');
		const anonymous = (label: string) => {
			const view = (() => `<p>${label}</p>`) as unknown as EcoPageComponent<any> & EcoFunctionComponent<any, any>;
			view.config = { integration: 'kitajs' };
			return view;
		};

		const [one, two] = [anonymous('one'), anonymous('two')];
		await handler.render(one, {});
		await handler.render(two, {});
		await handler.render(one, {});

		const files = execute.mock.calls.map(([options]) => options.file);
		expect(files[0]).not.toBe(files[1]);
		expect(files[2]).toBe(files[0]);
		execute.mockRestore();
	});

	it('builds no browser assets for a partial render', async () => {
		const { plugin } = await createPlugin();
		const handler = createRenderContext({ integrations: [plugin] });
		const buildAssets = vi.spyOn(ExplicitViewTestRenderer.prototype as any, 'buildPageClientBrowserAssets');

		const html = await (
			await handler.renderPartial(
				createView(() => '<p>fragment</p>'),
				{},
			)
		).text();

		expect(html).toContain('<p>fragment</p>');
		expect(buildAssets).not.toHaveBeenCalled();
		buildAssets.mockRestore();
	});

	it('plans an explicit view from its own components after a route rendered on the same renderer', async () => {
		const { plugin } = await createPlugin();
		const renderer = plugin.getRenderer() as unknown as ExplicitViewTestRenderer;
		const buildAssets = vi.spyOn(ExplicitViewTestRenderer.prototype as any, 'buildPageClientBrowserAssets');
		const routeChild = createView(() => '<i>child</i>');
		routeChild.config = {
			integration: 'kitajs',
			identity: {
				id: 'route-child',
				file: path.join(rootDir, 'src', 'components', 'route-child.kita.tsx'),
				integration: 'kitajs',
			},
		};
		const routePage = createView(() => '<p>route</p>');
		routePage.config = { ...routePage.config, dependencies: { components: [routeChild] } };
		const explicitView = createView(() => '<p>explicit</p>');

		await renderer.execute({
			file: path.join(rootDir, 'src', 'pages', 'index.kita.tsx'),
			pageModule: { default: routePage },
			params: {},
			query: {},
		});
		await renderer.renderExplicitView(explicitView, {}, {});

		const planFiles = buildAssets.mock.calls.map(([plan]) =>
			(plan as { sourceComponents: EcoComponent[] }).sourceComponents.map(
				(component) => component.config?.identity?.file,
			),
		);
		expect(planFiles[0]).toContain(path.join(rootDir, 'src', 'components', 'route-child.kita.tsx'));
		expect(planFiles[1]).not.toContain(path.join(rootDir, 'src', 'components', 'route-child.kita.tsx'));
		buildAssets.mockRestore();
	});

	it('hands the request to the render of a handler and of app.static(), so a view can stream', async () => {
		const { plugin, appConfig } = await createPlugin();
		const renderer = plugin.getRenderer();
		const renderExplicitView = vi.spyOn(renderer, 'renderExplicitView');
		const view = createView(() => '<p></p>', {});
		const request = new Request('http://localhost:3000/report');

		await { ...createRenderContext({ integrations: [plugin] }), request }.render(view);
		const matcher = new ExplicitStaticRouteMatcher({
			appConfig,
			routeRendererFactory: { getExplicitViewRenderer: () => renderer },
			staticRoutes: [{ path: '/report', loader: async () => ({ default: view }) }],
		});
		await matcher.handleMatch(matcher.match(['report'])!, request);

		expect(renderExplicitView.mock.calls.map(([, , ctx]) => ctx.request)).toEqual([request, request]);
	});

	it('refuses app.static() of a streaming view that is not a Dynamic Page', async () => {
		const { plugin, appConfig } = await createPlugin();
		const view = Object.assign(
			createView(() => '<p></p>'),
			{ stream: true },
		);
		const matcher = new ExplicitStaticRouteMatcher({
			appConfig,
			routeRendererFactory: { getExplicitViewRenderer: () => plugin.getRenderer() },
			staticRoutes: [{ path: '/report', loader: async () => ({ default: view }) }],
		});

		await expect(matcher.handleMatch(matcher.match(['report'])!)).rejects.toThrow(/view\.kita\.tsx.*stream: true/);
	});
});

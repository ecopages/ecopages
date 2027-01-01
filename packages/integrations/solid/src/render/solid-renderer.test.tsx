import { bindComponentIdentity, eco, type EcoComponent, type EcoPageFile } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { type PageClientPlan, requireAppRuntime } from '@ecopages/core/integration';
import { createTestAppConfig } from '@ecopages/testing';
import { type JSX, useHead } from '@solidjs/web';
import { createMemo, Loading, Show } from 'solid-js';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import { createRootAssets } from '../root/root-assets.ts';
import { readRootElement } from '../root/root-element.ts';
import { SolidRenderer, type SolidRendererSettings } from './solid-renderer.ts';
import { prepareView } from './solid-root.ts';

const FILE = '/app/src/pages/report.tsx';
const identity = (name: string) => ({
	id: name,
	file: name === 'report' ? FILE : `/app/src/${name}.tsx`,
	integration: 'solid',
});

const HtmlTemplate = eco.html<JSX.Element>({
	identity: identity('html'),
	integration: 'solid',
	render: (props) => (
		<html>
			<head />
			<body>{props.children}</body>
		</html>
	),
});

class TestRenderer extends SolidRenderer {
	htmlTemplate = HtmlTemplate;

	protected override async getHtmlTemplate() {
		return this.htmlTemplate as never;
	}

	protected override async resolveDependencies() {
		return [];
	}
}

async function createRendererWithApp(settings?: Partial<SolidRendererSettings>) {
	const appConfig = await createTestAppConfig({ rootDir: '/app' });
	vi.spyOn(requireAppRuntime(appConfig).processedAssets, 'lookupEntrySource').mockImplementation(
		(key) => ({ srcUrl: `/assets/${key}.js` }) as never,
	);
	const renderer = new TestRenderer(
		{
			appConfig,
			assetResolver: {
				processDependencies: async (dependencies: { groupedBundle?: object }[]) =>
					dependencies.map(({ groupedBundle }) => ({
						kind: 'script',
						srcUrl: '/assets/a.js',
						groupedBundle,
					})),
			} as never,
			resolvedIntegrationDependencies: [],
		},
		{ hydratePages: true, ...settings },
	);
	return { renderer, appConfig };
}

async function createRenderer(settings?: Partial<SolidRendererSettings>) {
	return (await createRendererWithApp(settings)).renderer;
}

type PageOptions = { stream?: boolean; layout?: EcoComponent; render: (props: { name?: string }) => JSX.Element };

const createPage = ({ render, stream = false, layout }: PageOptions) =>
	eco.page<{ name: string }, JSX.Element>({
		identity: identity('report'),
		integration: 'solid',
		cache: 'dynamic',
		stream,
		props: async () => ({ name: 'Ada' }),
		render,
		...(layout && { layout: layout as never }),
	});

async function execute(
	page: object,
	signal?: AbortSignal,
	htmlTemplate = HtmlTemplate,
	settings?: Partial<SolidRendererSettings>,
): Promise<BodyInit> {
	const { body } = await Object.assign(await createRenderer(settings), { htmlTemplate }).execute({
		file: FILE,
		pageModule: { default: page } as unknown as EcoPageFile,
		request: new Request('http://localhost/report'),
		signal,
	});
	return body as BodyInit;
}

const readHtml = (body: BodyInit) => new Response(body).text();

/** The opening tag of the root, as an element to read. */
function readRoot(html: string) {
	const [tag] = /<eco-solid-root[^>]*>/.exec(html)!;
	return readRootElement({
		getAttribute: (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1] ?? null,
	} as unknown as Element);
}

const Pending = (props: { onStart?: () => void }) => {
	const text = createMemo(() => {
		props.onStart?.();
		return new Promise<string>(() => {});
	});
	return <p>{text()}</p>;
};

const logs = () => [vi.spyOn(appLogger, 'warn'), vi.spyOn(appLogger, 'error')];

describe('SolidRenderer', () => {
	it.each([true, false])('makes a Page a root as hydratePages says: %s', async (hydratePages) => {
		const page = createPage({ render: () => <p>report</p> });

		const html = await readHtml(await execute(page, undefined, undefined, { hydratePages }));

		expect(html.includes('<eco-solid-root')).toBe(hydratePages);
	});

	it('puts a Page and its Layout in one root that names the Page and carries their props', async () => {
		const Layout = eco.layout<JSX.Element>({
			identity: identity('layout'),
			integration: 'solid',
			render: (props) => <main>{props.children}</main>,
		});

		const html = await readHtml(
			await execute(createPage({ layout: Layout as never, render: (props) => <h1>{props.name}</h1> })),
		);

		expect(html).toMatch(/<eco-solid-root[^>]*><main[^>]*>.*<h1[^>]*>Ada<\/h1>.*<\/main><\/eco-solid-root>/);
		expect(readRoot(html)).toMatchObject({
			kind: 'page',
			componentId: 'report',
			moduleUrl: expect.stringContaining('report'),
			payload: { props: { name: 'Ada' }, layouts: [{}] },
		});
		expect(html).toMatch(/<html><head>.*<\/head><body>/);
	});

	it.each([
		['marks where Layouts show the Page for a router that keeps them', { router: {} }, 2, '{}'],
		[
			'has no marks for a router that renders them again',
			{ router: { persistLayouts: false } },
			0,
			'{"persistLayouts":false}',
		],
		['has no marks without a router', {}, 0, null],
	])('%s', async (_, settings, outlets, options) => {
		const Layout = eco.layout<JSX.Element>({
			identity: identity('layout'),
			integration: 'solid',
			render: (props) => <main>{props.children}</main>,
		});
		const page = eco.page<object, JSX.Element>({
			identity: identity('report'),
			integration: 'solid',
			layout: [Layout, Layout] as never,
			render: () => <h1>Ada</h1>,
		});

		const html = await readHtml(await execute(page, undefined, HtmlTemplate, settings));

		expect(html.match(/<eco-solid-outlet /g) ?? []).toHaveLength(outlets);
		expect(/ data-eco-root-router="([^"]*)"/.exec(html)?.[1]?.replaceAll('&quot;', '"') ?? null).toBe(options);
		expect(html.includes('data-eco-document-owner="solid-router"')).toBe(options !== null);
	});

	it('hydrates a Layout written as a plain function with its Page', async () => {
		const Layout = ((props: { children?: JSX.Element }) => (
			<main>{props.children}</main>
		)) as unknown as EcoComponent;

		const html = await readHtml(await execute(createPage({ layout: Layout, render: () => <h1>Ada</h1> })));

		expect(html).toMatch(/<eco-solid-root[^>]*><main[^>]*>.*<h1[^>]*>Ada<\/h1>.*<\/main><\/eco-solid-root>/);
		expect(readRoot(html).payload).toMatchObject({ props: { name: 'Ada' }, layouts: [{}] });
	});

	it('reports a Layout that does not render its children', async () => {
		const Layout = eco.layout<JSX.Element>({
			identity: identity('layout'),
			integration: 'solid',
			render: () => <aside>Empty</aside>,
		});

		const [warn] = logs();

		await execute(createPage({ layout: Layout as never, render: () => <h1>Lost</h1> }));

		expect(warn!.mock.calls.flat()).toContainEqual(expect.stringContaining('did not render its children'));
	});

	it.each([true, false])('names the files of a Page whose Layout renders <body>, with stream: %s', async (stream) => {
		const Layout = eco.layout<JSX.Element>({
			identity: identity('layout'),
			integration: 'solid',
			render: (props) => <body>{props.children}</body>,
		});

		await expect(
			execute(createPage({ stream, layout: Layout as never, render: () => <h1>Report</h1> })),
		).rejects.toThrow(
			/renders <body> \(\/app\/src\/pages\/report\.tsx, \/app\/src\/layout\.tsx\)\..*Html template/,
		);
	});

	it('reports late content that renders <body>, and leaves it out', async () => {
		const [, error] = logs();
		const Late = () => {
			const text = createMemo(() => new Promise<string>((resolve) => setTimeout(resolve, 20, 'late text')));
			return <body>{text()}</body>;
		};

		const html = await readHtml(
			await execute(
				createPage({
					stream: true,
					render: () => (
						<Loading fallback={<p>Loading</p>}>
							<Late />
						</Loading>
					),
				}),
			),
		);

		expect(html).toContain('Loading');
		expect(html).not.toContain('late text</body>');
		expect(error!.mock.calls.flat().map(String).join()).toMatch(
			/renders <body> \(\/app\/src\/pages\/report\.tsx\)/,
		);
	});

	it('names, only in development, a prop JSON does not keep', async () => {
		const page = (props: object, layoutProps: Record<string, unknown> = {}) => {
			const Layout = eco.layout<JSX.Element>({
				identity: identity('layout'),
				integration: 'solid',
				render: (own) => <main>{own.children}</main>,
			});
			return eco.page<object, JSX.Element>({
				identity: identity('report'),
				integration: 'solid',
				cache: 'dynamic',
				props: async () => props,
				layout: { component: Layout as never, props: () => layoutProps },
				render: () => <h1>Report</h1>,
			});
		};
		onTestFinished(() => void vi.unstubAllEnvs());
		vi.stubEnv('NODE_ENV', 'development');

		await expect(execute(page({ post: { date: new Date(0) } }))).rejects.toThrow(
			'/app/src/pages/report.tsx got a Date as props.post.date',
		);
		await expect(execute(page({}, { onSelect: () => {} }))).rejects.toThrow(
			'/app/src/layout.tsx got a function as props.onSelect',
		);
		vi.stubEnv('NODE_ENV', 'test');
		await expect(execute(page({ date: new Date(0) }))).resolves.toBeDefined();
	});

	it.each([
		['development', '/assets/comments.js'],
		['production', undefined],
	])('takes any prop in %s for a component no document shows as an island', async (environment, moduleUrl) => {
		onTestFinished(() => void vi.unstubAllEnvs());
		vi.stubEnv('NODE_ENV', environment);
		const Comments = eco.component<{ date: Date }, JSX.Element>({
			identity: identity('comments'),
			integration: 'solid',
			render: (props) => <time>{props.date.toISOString()}</time>,
		});
		const appConfig = await createTestAppConfig({ rootDir: '/app' });
		vi.spyOn(requireAppRuntime(appConfig).processedAssets, 'lookupEntrySource').mockReturnValue(
			(moduleUrl && { srcUrl: moduleUrl }) as never,
		);
		const prepare = () =>
			prepareView(
				appConfig,
				{ component: Comments as EcoComponent, props: { date: new Date(0) }, hydrates: true },
				'eco-1-',
				{},
			);

		expect((await prepare()).open === '').toBe(moduleUrl === undefined);

		if (!moduleUrl) return;
		const bootstrap = { importPath: 'boot', developmentImportPath: 'boot', scriptId: 'boot' };
		await createRootAssets(appConfig, [{ file: '/app/src/comments.tsx' }], { direct: bootstrap, late: bootstrap });
		await expect(prepare()).rejects.toThrow('/app/src/comments.tsx got a Date as props.date');
	});

	it.each(['development', 'production'])(
		'keeps a non-island partial root static in %s, although it has a browser module',
		async (environment) => {
			onTestFinished(() => void vi.unstubAllEnvs());
			vi.stubEnv('NODE_ENV', environment);
			const Comments = eco.component<{ date: Date }, JSX.Element>({
				identity: identity('comments'),
				integration: 'solid',
				render: (props) => <time>{props.date.toISOString()}</time>,
			});

			const { html } = await (
				await createRenderer()
			).renderExplicitPartial(Comments as EcoComponent<{ date: Date }>, { date: new Date(0) }, {});

			expect(html).not.toContain('eco-solid-root');
			expect(html).toMatch(/<time[^>]*>1970-01-01T00:00:00.000Z<\/time>$/);
		},
	);

	it.each(['development', 'production'])('makes a declared island a partial root in %s', async (environment) => {
		onTestFinished(() => void vi.unstubAllEnvs());
		vi.stubEnv('NODE_ENV', environment);
		const Like = eco.component<object, JSX.Element>({
			identity: identity('like'),
			integration: 'solid',
			island: true,
			render: () => <button>like</button>,
		});

		const { html } = await (await createRenderer()).renderExplicitPartial(Like as EcoComponent<object>, {}, {});

		expect(html).toMatch(/<eco-solid-root[^>]* data-eco-island=""[^>]*><button[^>]*>like<\/button>/);
	});

	it.each([true, false])('fails around an Html template without <head>, with stream: %s', async (stream) => {
		const headless = eco.html<JSX.Element>({
			identity: identity('html'),
			integration: 'solid',
			render: (props) => (
				<html>
					<body>{props.children}</body>
				</html>
			),
		});

		await expect(
			execute(createPage({ stream, render: () => <h1>Report</h1> }), undefined, headless),
		).rejects.toThrow('The Html template renders no <head>');
	});

	it.each([true, false])('keeps the status of an HttpError a Page throws, with stream: %s', async (stream) => {
		const page = createPage({
			stream,
			render: () => {
				throw HttpError.NotFound('No such report');
			},
		});

		await expect(execute(page)).rejects.toMatchObject({ status: 404 });
	});

	it('fails a stored Page whose late content failed without an <Errored>, which stops the Page in the browser', async () => {
		const Failing = () => {
			const text = createMemo(() => Promise.reject<string>(new Error('service down')));
			return <p>{text()}</p>;
		};
		const page = eco.page<object, JSX.Element>({
			identity: identity('report'),
			integration: 'solid',
			cache: 'static',
			render: () => (
				<Loading fallback={<p>Loading</p>}>
					<Failing />
				</Loading>
			),
		});

		await expect(execute(page)).rejects.toThrow('service down');
	});

	describe('useHead', () => {
		const Robots = () => {
			useHead({ tag: 'meta', props: { name: 'robots', content: 'noindex' } });
			return <p>robots</p>;
		};
		const Late = () => {
			const ready = createMemo(async () => {
				await new Promise((resolve) => setTimeout(resolve, 5));
				return true;
			});
			return (
				<Show when={ready()}>
					<Robots />
				</Show>
			);
		};

		it.each([true, false])('fails a Page that calls it, with stream: %s', async (stream) => {
			await expect(execute(createPage({ stream, render: () => <Robots /> }))).rejects.toMatchObject({
				cause: expect.objectContaining({ message: expect.stringContaining('called useHead') }),
			});
		});

		it.each([true, false])('reports late content that calls it, with stream: %s', async (stream) => {
			const error = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
			const page = createPage({
				stream,
				render: () => (
					<Loading fallback={<i>Loading</i>}>
						<Late />
					</Loading>
				),
			});

			const html = await new Response(await execute(page)).text();

			expect(html).not.toContain('noindex');
			expect(JSON.stringify(error.mock.calls.flat().map(String))).toContain('called useHead');
		});

		it('works in an Html template', async () => {
			const Html = eco.html<JSX.Element>({
				identity: identity('html'),
				integration: 'solid',
				render: () => (
					<html>
						<head />
						<body>
							<Robots />
						</body>
					</html>
				),
			}) as unknown as EcoComponent;

			const { html } = await (
				await createRenderer()
			).renderComponent({ component: Html, props: {}, documentPart: 'html' });

			expect(html).toMatch(/<head>.*noindex.*<\/head>/);
		});
	});

	it.each([true, false])('logs nothing for a visitor who leaves, with stream: %s', async (stream) => {
		const reports = logs();
		const client = new AbortController();
		const started = Promise.withResolvers<void>();
		const page = createPage({
			stream,
			render: () => (
				<Loading fallback={<i>Loading</i>}>
					<Pending onStart={started.resolve} />
				</Loading>
			),
		});

		const read = execute(page, client.signal)
			.then(readHtml)
			.catch(() => 'stopped');
		await started.promise;
		await new Promise((resolve) => setTimeout(resolve, 5));
		client.abort(new Error('client left'));
		await read;

		for (const report of reports) expect(report).not.toHaveBeenCalled();
	});

	describe('MDX Pages', () => {
		it('normalizes an MDX Page module loaded via moduleLoader and composes its Layout in one root', async () => {
			const Layout = eco.layout<JSX.Element>({
				identity: identity('layout'),
				integration: 'solid',
				render: (props) => <article class="mdx-layout">{props.children}</article>,
			});
			const mdxFile = '/app/src/pages/guide.mdx';
			const config = bindComponentIdentity(
				{ id: 'guide', file: mdxFile, integration: 'solid' },
				{ layout: Layout },
			);
			const MdxPage = Object.assign(() => <h1>Guide</h1>, { config });
			const { renderer, appConfig } = await createRendererWithApp({ mdxExtensions: ['.mdx'] });
			vi.spyOn(requireAppRuntime(appConfig).moduleLoader, 'importModule').mockResolvedValue({
				default: MdxPage,
				config,
				getMetadata: () => ({ title: 'Guide Title', description: 'Guide Description' }),
			});

			const { body } = await renderer.execute({
				file: mdxFile,
				request: new Request('http://localhost/guide/'),
			});
			const html = await readHtml(body as BodyInit);

			expect(html).toMatch(
				/<eco-solid-root[^>]*><article[^>]*class="mdx-layout"[^>]*>.*<h1[^>]*>Guide<\/h1>.*<\/article><\/eco-solid-root>/,
			);
			expect(readRoot(html)).toMatchObject({
				kind: 'page',
				componentId: 'guide',
				payload: { props: {}, layouts: [{}] },
			});
		});

		it('rejects an MDX Page whose default export is not callable', async () => {
			const { renderer, appConfig } = await createRendererWithApp({ mdxExtensions: ['.mdx'] });
			vi.spyOn(requireAppRuntime(appConfig).moduleLoader, 'importModule').mockResolvedValue({
				default: 'not-a-function',
			});

			await expect(
				renderer.execute({ file: '/app/src/pages/bad.mdx', request: new Request('http://localhost/bad/') }),
			).rejects.toThrow('MDX file must export a callable default component.');
		});

		it('emits deduplicated browser build entries for Solid MDX sourceComponents when hydrating, excluding islands and foreign entries', async () => {
			const postA = eco.component<object, JSX.Element>({
				identity: { id: 'post-a', file: 'src/content/posts/a.mdx', integration: 'solid' },
				integration: 'solid',
				render: () => <p>A</p>,
			}) as unknown as EcoComponent;
			const postB = eco.component<object, JSX.Element>({
				identity: { id: 'post-b', file: 'src/content/posts/b.mdx', integration: 'solid' },
				integration: 'solid',
				render: () => <p>B</p>,
			}) as unknown as EcoComponent;
			const foreignMdx = eco.component<object, JSX.Element>({
				identity: { id: 'foreign', file: 'src/content/posts/foreign.mdx', integration: 'react' },
				integration: 'react',
				render: () => <p>Foreign</p>,
			}) as unknown as EcoComponent;
			const tsxComp = eco.component<object, JSX.Element>({
				identity: { id: 'card', file: 'src/components/card.tsx', integration: 'solid' },
				integration: 'solid',
				render: () => <p>Card</p>,
			}) as unknown as EcoComponent;

			const plan: PageClientPlan = {
				currentIntegrationName: 'solid',
				integrationNames: new Set(['solid']),
				lazyTriggers: [],
				lazyClientEntries: [],
				lazyConfigs: [],
				islandEntries: [
					{ file: 'src/content/posts/b.mdx', component: postB, integrationName: 'solid', declared: true },
				],
				sourceComponents: [postA, postA, postB, foreignMdx, tsxComp],
			};

			const hydrating = await createRenderer({ hydratePages: true, mdxExtensions: ['.mdx'] });
			const entries = await hydrating['integrationHooks'].collectAppBrowserClientBuildEntries!(plan);
			const sourceKeys = entries
				.map(({ dependency }) => (dependency.source === 'file' ? dependency.sourceKey : undefined))
				.filter((key): key is string => key !== undefined);

			expect(sourceKeys).toEqual(['src/content/posts/b.mdx', 'src/content/posts/a.mdx']);

			const staticNoIslands = await createRenderer({ hydratePages: false, mdxExtensions: ['.mdx'] });
			expect(
				await staticNoIslands['integrationHooks'].collectAppBrowserClientBuildEntries!({
					...plan,
					islandEntries: [],
				}),
			).toEqual([]);
		});
	});
});

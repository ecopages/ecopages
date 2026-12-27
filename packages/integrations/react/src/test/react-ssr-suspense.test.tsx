import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { eco, type EcoComponent, type HtmlTemplateProps } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { IntegrationRendererRenderOptions } from '@ecopages/core/integration';
import type { AssetProcessingService } from '@ecopages/core/integration/build';
import {
	runWithComponentRenderContext,
	type ComponentRenderInput,
	type ComponentRenderResult,
} from '@ecopages/core/integration';
import { createDeferredIntegrationPlugin, createTestAppConfig } from '@ecopages/testing';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import {
	createContext,
	createElement,
	lazy,
	Suspense,
	useContext,
	useId,
	ViewTransition,
	type ComponentType,
	type JSX,
	type ReactNode,
} from 'react';
import { ReactRenderer, type ReactRendererConfig } from '../render/react-renderer.ts';
import { getForeignSubtreeKey, renderForeignSubtreeBoundary } from '../hydration/foreign-subtree.ts';
import { renderReactHtml, resolveReactRuntimeModules, runWithRenderBudget } from '../render/react-runtime.ts';

class TestReactRenderer extends ReactRenderer {
	protected override async getHtmlTemplate() {
		return (({ children }: HtmlTemplateProps) => (
			<html>
				<body>{children}</body>
			</html>
		)) as IntegrationRendererRenderOptions<ReactNode>['HtmlTemplate'];
	}

	protected override async resolveDependencies() {
		return [];
	}
}

const testDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'react-ssr-suspense-')));
const SUSPENSE_FALLBACK = <i>loading</i>;
const FALLBACK = renderToStaticMarkup(SUSPENSE_FALLBACK);

function Suspended({ children }: { children?: ReactNode }) {
	return <Suspense fallback={SUSPENSE_FALLBACK}>{children}</Suspense>;
}

/**
 * Narrows what `eco.page()`, `eco.layout()` and `eco.component()` return to the renderer's input type in one place.
 */
function asEcoComponent(view: object): EcoComponent {
	return view as unknown as EcoComponent;
}

afterAll(() => {
	rmSync(testDir, { recursive: true, force: true });
});

async function createRenderer(
	renderDeferredComponent?: (input: ComponentRenderInput) => Promise<ComponentRenderResult>,
	reactConfig?: ReactRendererConfig,
) {
	const appConfig = await createTestAppConfig({
		distDir: testDir,
		integrations: [createDeferredIntegrationPlugin({ renderComponent: renderDeferredComponent })],
	});
	return new TestReactRenderer({
		appConfig,
		assetResolver: {
			processDependencies: vi.fn(async () => []),
		} as unknown as AssetProcessingService,
		reactConfig,
	});
}

/**
 * A `lazy` component whose module settles on a later macrotask, so the first render pass always suspends.
 */
function lazyNever<P extends object>() {
	return lazy(() => new Promise<{ default: ComponentType<P> }>(() => {}));
}

function lazyAfterTick<P extends object>(load: () => ComponentType<P> | Error) {
	return lazy(
		() =>
			new Promise<{ default: ComponentType<P> }>((resolve, reject) => {
				setTimeout(() => {
					const result = load();
					if (result instanceof Error) {
						reject(result);
					} else {
						resolve({ default: result });
					}
				}, 5);
			}),
	);
}

async function renderPage(renderer: ReactRenderer, Page: object, Layout?: object): Promise<string> {
	const body = await renderer.render({
		file: path.join(testDir, 'pages/index.tsx'),
		params: {},
		query: {},
		props: {},
		metadata: { title: 'Suspense', description: 'Suspense' },
		Page: asEcoComponent(Page) as IntegrationRendererRenderOptions<ReactNode>['Page'],
		Layout: (Layout && asEcoComponent(Layout)) as IntegrationRendererRenderOptions<ReactNode>['Layout'],
		HtmlTemplate: (({ children }: HtmlTemplateProps) => (
			<html>
				<head />
				<body>{children}</body>
			</html>
		)) as IntegrationRendererRenderOptions<ReactNode>['HtmlTemplate'],
		resolvedDependencies: [],
		pageProps: {},
	});
	return await new Response(body as BodyInit).text();
}

/**
 * Renders like `renderPage` and returns the messages of the errors logged with `console.error` meanwhile.
 */
async function renderPageCapturingLoggedErrors(renderer: ReactRenderer, Page: object) {
	const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
	try {
		const html = await renderPage(renderer, Page);
		const errors = consoleError.mock.calls
			.flat()
			.flatMap((logged) => (logged instanceof Error ? [logged.message] : []));
		return { html, errors };
	} finally {
		consoleError.mockRestore();
	}
}

const DeferredWidget = eco.component<{ label?: string; children?: ReactNode }, string>({
	identity: {
		id: 'deferred-widget',
		file: '/app/components/deferred-widget.deferred.tsx',
		integration: 'deferred',
	},
	integration: 'deferred',
	render: () => '',
});
const ForeignWidget = DeferredWidget as unknown as ComponentType<{ label?: string; children?: ReactNode }>;

describe('React server rendering waits for Suspense', () => {
	it('renders a lazy component inside a Page on the server', async () => {
		const LazyContent = lazyAfterTick(() => () => <p>lazy page content</p>);
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => (
				<main>
					<Suspended>
						<LazyContent />
					</Suspended>
				</main>
			),
		});

		const html = await renderPage(await createRenderer(), Page);

		expect(html).toContain('<p>lazy page content</p>');
		expect(html).not.toContain(FALLBACK);
	});

	it('renders a lazy component inside a layout on the server', async () => {
		const LazyNav = lazyAfterTick(() => () => <nav>lazy layout nav</nav>);
		const Layout = eco.layout<JSX.Element>({
			integration: 'react',
			render: ({ children }) => (
				<div data-layout="root">
					<Suspended>
						<LazyNav />
					</Suspended>
					{children as ReactNode}
				</div>
			),
		});
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			layout: Layout as never,
			render: () => <p>page body</p>,
		});

		const html = await renderPage(await createRenderer(), Page, Layout);

		expect(html).toContain('<nav>lazy layout nav</nav>');
		expect(html).toContain('<p>page body</p>');
		expect(html).not.toContain(FALLBACK);
	});

	it('renders a lazy component inside a React island of a non-React Page on the server', async () => {
		const LazyWidget = lazyAfterTick(() => () => <span>lazy island content</span>);
		const Island = eco.component<Record<string, never>, JSX.Element>({
			integration: 'react',
			render: () => (
				<section>
					<Suspended>
						<LazyWidget />
					</Suspended>
				</section>
			),
		});

		const renderer = await createRenderer();
		const { value: result } = await runWithComponentRenderContext({ currentIntegration: 'kitajs' }, async () =>
			renderer.renderComponent({
				component: asEcoComponent(Island),
				props: {},
				integrationContext: { componentInstanceId: 'island-lazy' },
			}),
		);

		expect(result.html).toContain('<span>lazy island content</span>');
		expect(result.html).not.toContain(FALLBACK);
	});

	it('resolves a foreign child rendered inside a suspended tree', async () => {
		const LazyHost = lazyAfterTick(() => () => (
			<aside>
				<ForeignWidget />
			</aside>
		));
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			dependencies: { components: [DeferredWidget] },
			render: () => (
				<main>
					<Suspended>
						<LazyHost />
					</Suspended>
				</main>
			),
		});

		const html = await renderPage(await createRenderer(undefined, { hydratePages: true }), Page);

		expect(html).toContain(
			`<aside>${renderForeignSubtreeBoundary(
				getForeignSubtreeKey(DeferredWidget, {}),
				'<button data-testid="deferred-widget">Deferred widget</button>',
			)}</aside>`,
		);
		expect(html).not.toContain('__ECO_');
		expect(html).not.toContain(FALLBACK);
	});

	it('wraps a foreign child of a Layout when the Page hydrates, though the Layout declares no script', async () => {
		const Layout = eco.layout<JSX.Element>({
			integration: 'react',
			dependencies: { components: [DeferredWidget] },
			render: ({ children }) => (
				<div data-layout="root">
					<ForeignWidget />
					{children as ReactNode}
				</div>
			),
		});
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			layout: Layout as never,
			render: () => <p>page body</p>,
		});

		const html = await renderPage(await createRenderer(undefined, { hydratePages: true }), Page, Layout);

		expect(html).toContain(
			`<div data-layout="root">${renderForeignSubtreeBoundary(
				getForeignSubtreeKey(DeferredWidget, {}),
				'<button data-testid="deferred-widget">Deferred widget</button>',
			)}`,
		);
	});

	it('renders a Page and a Layout with a foreign child as one tree, with the ids the browser hydrates', async () => {
		const Name = createContext('missing');
		const Id = ({ of }: { of: string }) => <i data-of={of}>{useId()}</i>;
		const compose = (widget: ReactNode) => {
			const Layout = ({ children }: { children?: ReactNode }) => (
				<Name.Provider value="from the layout">
					{widget}
					<Id of="layout" />
					{children}
				</Name.Provider>
			);
			const Content = () => (
				<main>
					<p>{useContext(Name)}</p>
					<Id of="page" />
				</main>
			);
			return { Layout, Content };
		};
		const ids = (html: string) => html.match(/<i data-of="\w+">[^<]+<\/i>/g);
		const server = compose(<ForeignWidget />);
		const browser = compose(createElement('eco-foreign-subtree'));
		const Layout = eco.layout<JSX.Element>({
			integration: 'react',
			dependencies: { components: [DeferredWidget] },
			render: ({ children }) => server.Layout({ children: children as ReactNode }),
		});
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			layout: Layout as never,
			render: () => <server.Content />,
		});

		const html = await renderPage(await createRenderer(undefined, { hydratePages: true }), Page, Layout);

		expect(html).toContain('<p>from the layout</p>');
		expect(html).toContain('<button data-testid="deferred-widget">');
		expect(ids(html)).toHaveLength(2);
		expect(ids(html)).toEqual(
			ids(
				renderToString(
					<browser.Layout>
						<browser.Content />
					</browser.Layout>,
				),
			),
		);
	});

	it('renders suspended React children of a foreign component before the foreign component wraps them', async () => {
		const renderer = await createRenderer(async (input) => ({
			html: `<div data-host>${String(input.children ?? '')}</div>`,
			canAttachAttributes: true,
			integrationName: 'deferred',
		}));
		const LazyChild = lazyAfterTick(() => () => <p>lazy child of a foreign host</p>);
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			dependencies: { components: [DeferredWidget] },
			render: () => (
				<main>
					<ForeignWidget>
						<Suspended>
							<LazyChild />
						</Suspended>
					</ForeignWidget>
				</main>
			),
		});

		const html = await renderPage(renderer, Page);

		expect(html).toMatch(
			/<div data-host>(<!--[^>]*-->)*<p>lazy child of a foreign host<\/p>(<!--[^>]*-->)*<\/div>/,
		);
		expect(html).not.toContain('__ECO_');
		expect(html).not.toContain(FALLBACK);
	});

	it('keeps resolved child HTML raw when it renders inside a suspended subtree', async () => {
		const LazyFrame = lazyAfterTick(() => ({ children }: { children?: ReactNode }) => (
			<div data-frame="lazy">{children}</div>
		));
		const Frame = eco.component<{ children?: ReactNode }, JSX.Element>({
			integration: 'react',
			render: ({ children }) => (
				<section>
					<Suspended>
						<LazyFrame>{children}</LazyFrame>
					</Suspended>
				</section>
			),
		});

		const renderer = await createRenderer();
		const result = await renderer.renderComponentWithForeignChildren({
			component: asEcoComponent(Frame),
			props: {},
			children: '<b data-raw>raw</b>',
			integrationContext: { componentInstanceId: 'frame' },
		});

		expect(result.html).toContain('<div data-frame="lazy"><b data-raw>raw</b></div>');
		expect(result.html.match(/data-raw/g)).toHaveLength(1);
		expect(result.html).not.toContain('__ECO_RAW_HTML_CHILD_');
	});

	it('keeps foreign children of concurrent renders apart when they share a lazy component', async () => {
		const renderer = await createRenderer(async (input) => ({
			html: `<em>${String(input.props.label)}</em>`,
			canAttachAttributes: true,
			integrationName: 'deferred',
		}));
		const SharedLazy = lazyAfterTick(() => ({ label }: { label: string }) => <ForeignWidget label={label} />);
		const createPage = (label: string) =>
			eco.page<Record<string, unknown>, JSX.Element>({
				integration: 'react',
				dependencies: { components: [DeferredWidget] },
				render: () => (
					<main>
						<Suspended>
							<SharedLazy label={label} />
						</Suspended>
					</main>
				),
			});

		const [first, second] = await Promise.all([
			renderPage(renderer, createPage('first')),
			renderPage(renderer, createPage('second')),
		]);

		expect(first).toContain('<em>first</em>');
		expect(first).not.toContain('<em>second</em>');
		expect(second).toContain('<em>second</em>');
		expect(second).not.toContain('<em>first</em>');
	});

	it.each([
		{
			cause: 'a lazy import rejects',
			message: 'lazy import failed',
			Failing: lazyAfterTick(() => new Error('lazy import failed')),
		},
		{
			cause: 'a lazy import rejects with AbortError',
			message: 'lazy import aborted',
			Failing: lazyAfterTick(() => new DOMException('lazy import aborted', 'AbortError')),
		},
		{
			cause: 'a component inside the boundary throws',
			message: 'component render failed',
			Failing: () => {
				throw new Error('component render failed');
			},
		},
	])(
		'serves the boundary fallback, renders the rest of the Page and logs the error when $cause',
		async ({ message, Failing }) => {
			const Page = eco.page<Record<string, unknown>, JSX.Element>({
				integration: 'react',
				render: () => (
					<main>
						<p>rest of the page</p>
						<Suspended>
							<Failing />
						</Suspended>
					</main>
				),
			});

			const { html, errors } = await renderPageCapturingLoggedErrors(await createRenderer(), Page);

			expect(html).toContain('<p>rest of the page</p>');
			expect(html).toContain(FALLBACK);
			expect(errors).toEqual([message]);
		},
	);

	it('logs the error of every failing boundary', async () => {
		const FirstFailing = lazyAfterTick(() => new Error('first boundary failed'));
		const SecondFailing = () => {
			throw new Error('second boundary failed');
		};
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => (
				<main>
					<Suspended>
						<FirstFailing />
					</Suspended>
					<Suspended>
						<SecondFailing />
					</Suspended>
				</main>
			),
		});

		const { html, errors } = await renderPageCapturingLoggedErrors(await createRenderer(), Page);

		expect(html.split(FALLBACK)).toHaveLength(3);
		expect(errors.sort()).toEqual(['first boundary failed', 'second boundary failed']);
	});

	it('fails the render with the original error when a component outside every boundary throws', async () => {
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => {
				throw new Error('page failed');
			},
		});

		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		try {
			const render = renderPage(await createRenderer(), Page);

			await expect(render).rejects.toThrow('page failed');
			await expect(render).rejects.toHaveProperty('cause.message', 'page failed');
		} finally {
			consoleError.mockRestore();
		}
	});

	it.each([
		['a redirect', Response.redirect('https://example.com/new?token=SECRET', 302)],
		['a 404', HttpError.NotFound('Unknown post')],
	])('serves the fallback of a boundary that throws %s, and warns where to throw it', async (_name, thrown) => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		onTestFinished(() => {
			consoleError.mockRestore();
			consoleWarn.mockRestore();
		});
		const Post = lazyAfterTick(() => () => {
			throw thrown;
		});
		const Page = eco.page({
			integration: 'react',
			render: () => (
				<main>
					<Suspended>
						<Post />
					</Suspended>
				</main>
			),
		});

		expect(await renderPage(await createRenderer(), Page)).toContain(FALLBACK);

		expect(consoleError).not.toHaveBeenCalled();
		expect(consoleWarn).toHaveBeenCalledOnce();
		const message = consoleWarn.mock.calls[0]!.join(' ');
		expect(message).toMatch(/inside a <Suspense> boundary.*Throw it outside the boundary/);
		expect(message).not.toContain('SECRET');
	});

	it('keeps a large resolved boundary inline instead of revealing it with a script', async () => {
		const largeText = 'x'.repeat(20_000);
		const LazyLarge = lazyAfterTick(() => () => <article>{largeText}</article>);
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => (
				<main>
					<Suspended>
						<LazyLarge />
					</Suspended>
				</main>
			),
		});

		const html = await renderPage(await createRenderer(), Page);

		expect(html).toContain(`<article>${largeText}</article>`);
		expect(html).not.toContain('<script');
		expect(html).not.toContain('<template');
		expect(html).not.toContain(FALLBACK);
	});

	it('serves the fallback when a lazy import never settles', async () => {
		const NeverContent = lazyNever();
		const pageFile = path.join(testDir, 'pages/index.tsx');
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			identity: { id: 'index', file: pageFile, integration: 'react' },
			render: () => (
				<main>
					<p>rest of the page</p>
					<Suspended>
						<NeverContent />
					</Suspended>
				</main>
			),
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const started = Date.now();

		try {
			const html = await renderPage(await createRenderer(undefined, { renderTimeoutMs: 50 }), Page);
			const elapsed = Date.now() - started;

			expect(elapsed).toBeGreaterThanOrEqual(50);
			expect(elapsed).toBeLessThan(2_000);
			expect(html).toContain('<p>rest of the page</p>');
			expect(html).toContain(FALLBACK);
			expect(html).not.toContain('never');
			expect(html).not.toContain('<script');
			expect(warn.mock.calls.flat().join(' ')).toContain(pageFile);
			expect(warn.mock.calls.flat().join(' ')).toMatch(/did not settle in time/);
			expect(error).not.toHaveBeenCalled();
		} finally {
			warn.mockRestore();
			error.mockRestore();
		}
	});

	it('fails the render when the shell does not finish within the render time limit', async () => {
		const NeverContent = lazyNever();
		const pageFile = path.join(testDir, 'pages/index.tsx');
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			identity: { id: 'index', file: pageFile, integration: 'react' },
			render: () => (
				<main>
					<NeverContent />
				</main>
			),
		});
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		try {
			const render = renderPage(await createRenderer(undefined, { renderTimeoutMs: 50 }), Page);

			await expect(render).rejects.toHaveProperty('cause.name', 'ReactRenderError');
			await expect(render).rejects.toHaveProperty(
				'cause.message',
				`React server rendering of ${pageFile} produced no HTML: its shell did not finish within the 50ms render time limit.`,
			);
		} finally {
			error.mockRestore();
		}
	});

	it('keeps the Island Host attributes of an island whose boundary timed out', async () => {
		const NeverContent = lazyNever();
		const Island = eco.component<Record<string, never>, JSX.Element>({
			integration: 'react',
			identity: { id: 'timed-out-island', file: 'components/timed-out-island.tsx', integration: 'react' },
			render: () => (
				<section>
					<Suspended>
						<NeverContent />
					</Suspended>
				</section>
			),
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		try {
			const renderer = await createRenderer(undefined, { renderTimeoutMs: 50 });
			const { value: result } = await runWithComponentRenderContext({ currentIntegration: 'kitajs' }, async () =>
				renderer.renderComponent({
					component: asEcoComponent(Island),
					props: {},
					integrationContext: { componentInstanceId: 'island-timed-out' },
				}),
			);

			expect(result.html).toContain(FALLBACK);
			expect(result.html).not.toContain('<script');
			expect(result.canAttachAttributes).toBe(true);
			expect(result.rootAttributes).toBeDefined();
		} finally {
			warn.mockRestore();
		}
	});

	it('waits 10 seconds by default', async () => {
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => <main>ready</main>,
		});
		const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

		try {
			await renderPage(await createRenderer(), Page);
			const delays = setTimeoutSpy.mock.calls.map(([, delay]) => delay ?? 0);

			expect(delays.some((delay) => delay > 9_000 && delay <= 10_000)).toBe(true);
		} finally {
			setTimeoutSpy.mockRestore();
		}
	});

	it('serves the fallback of a timed-out boundary at the root of a tree', async () => {
		const runtime = resolveReactRuntimeModules(undefined);
		const NeverContent = lazyNever();
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		try {
			const html = await renderReactHtml(
				runtime,
				<Suspended>
					<NeverContent />
				</Suspended>,
				{ timeoutMs: 50, label: 'root boundary' },
			);

			expect(html).toContain(FALLBACK);
			expect(html).toContain('<!--$!-->');
			expect(html).not.toContain('<script');
		} finally {
			warn.mockRestore();
		}
	});

	it.each([undefined, 'eco-1a2b3c4d-1'])(
		'writes no script of its own for a document that shows a fallback, with the id prefix %s',
		async (identifierPrefix) => {
			const NeverContent = lazyNever();
			const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
			onTestFinished(() => warn.mockRestore());

			const html = await renderReactHtml(
				resolveReactRuntimeModules(undefined),
				<html>
					<body>
						<Suspended>
							<NeverContent />
						</Suspended>
					</body>
				</html>,
				{ timeoutMs: 50, label: 'document', identifierPrefix },
			);

			expect(html).toContain(FALLBACK);
			expect(html).not.toContain('<script');
		},
	);

	it.each([
		['in a boundary', (content: ReactNode) => <Suspended>{content}</Suspended>],
		['in the shell', (content: ReactNode) => <main>{content}</main>],
	])('fails with the reason and logs nothing when the client leaves a tree waiting %s', async (_name, tree) => {
		const NeverContent = lazyNever();
		const logs = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((log) =>
			log.mockImplementation(() => undefined),
		);
		const client = new AbortController();
		const removed = vi.spyOn(client.signal, 'removeEventListener');
		const reason = new Error('left');

		try {
			const rendered = renderReactHtml(resolveReactRuntimeModules(undefined), tree(<NeverContent />), {
				timeoutMs: 60_000,
				clientSignal: client.signal,
				label: 'left tree',
			});
			setTimeout(() => client.abort(reason), 5);

			await expect(rendered).rejects.toBe(reason);
			for (const log of logs) expect(log).not.toHaveBeenCalled();
			expect(removed).toHaveBeenCalled();
		} finally {
			for (const log of logs) log.mockRestore();
		}
	});

	it('shares one deadline and one warning across the React renders of one route', async () => {
		const runtime = resolveReactRuntimeModules(undefined);
		const NeverContent = lazyNever();
		const tree = (label: string) => (
			<div>
				<p>{label}</p>
				<Suspended>
					<NeverContent />
				</Suspended>
			</div>
		);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const started = Date.now();

		try {
			const [first, second] = await runWithRenderBudget({ timeoutMs: 200, label: 'the route' }, async () => [
				await renderReactHtml(runtime, tree('first tree'), { timeoutMs: 200, label: 'first' }),
				await renderReactHtml(runtime, tree('second tree'), { timeoutMs: 200, label: 'second' }),
			]);
			const elapsed = Date.now() - started;

			expect(elapsed).toBeLessThan(400);
			expect(first).toContain('<p>first tree</p>');
			expect(second).toContain('<p>second tree</p>');
			expect(second).toContain(FALLBACK);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls.flat().join(' ')).toContain('the route');
		} finally {
			warn.mockRestore();
		}
	});

	it('keeps a boundary that renders a precedence stylesheet in place', async () => {
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => (
				<main>
					<p>rest of the page</p>
					<Suspended>
						<>
							<link rel="stylesheet" href="/theme.css" precedence="default" />
							<p>styled</p>
						</>
					</Suspended>
				</main>
			),
		});

		const html = await renderPage(await createRenderer(), Page);

		expect(html).toContain('<link rel="stylesheet" href="/theme.css" data-precedence="default"/>');
		expect(html).toContain('<p>rest of the page</p><!--$--><p>styled</p><!--/$-->');
	});

	it('fails the render when a boundary holds an eager image inside a view transition', async () => {
		const pageFile = path.join(testDir, 'pages/index.tsx');
		const createPage = (loading: 'eager' | 'lazy') =>
			eco.page<Record<string, unknown>, JSX.Element>({
				integration: 'react',
				identity: { id: 'index', file: pageFile, integration: 'react' },
				render: () => (
					<main>
						<Suspended>
							<ViewTransition>
								<img src="/photo.png" alt="" loading={loading} />
							</ViewTransition>
						</Suspended>
					</main>
				),
			});

		const render = renderPage(await createRenderer(), createPage('eager'));

		await expect(render).rejects.toThrow(pageFile);
		await expect(render).rejects.toThrow(/loading="lazy"/);
		expect(await renderPage(await createRenderer(), createPage('lazy'))).toContain('<!--$--><img src="/photo.png"');
	});

	it('fails the render of a tree whose ids have a prefix, such as an island, when React moves a boundary out of line', async () => {
		const runtime = resolveReactRuntimeModules(testDir);
		const render = (loading: 'eager' | 'lazy') =>
			renderReactHtml(
				runtime,
				<section>
					<Suspended>
						<ViewTransition>
							<img src="/photo.png" alt="" loading={loading} />
						</ViewTransition>
					</Suspended>
				</section>,
				{ timeoutMs: 1000, label: 'photo.tsx', identifierPrefix: 'eco-7' },
			);

		await expect(render('eager')).rejects.toThrow(/React server rendering of photo\.tsx moved a Suspense boundary/);
		expect(await render('lazy')).toContain('<img src="/photo.png"');
	});

	it('fails the render when React moves a boundary inside a table out of line', async () => {
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => (
				<table>
					<Suspense fallback={<tbody />}>
						<ViewTransition>
							<tbody>
								<tr>
									<td>
										<img src="/photo.png" alt="" />
									</td>
								</tr>
							</tbody>
						</ViewTransition>
					</Suspense>
				</table>
			),
		});

		await expect(renderPage(await createRenderer(), Page)).rejects.toThrow(/out of line/);
	});

	it('renders user markup that mentions an outlined segment id and the reveal function', async () => {
		const userMarkup = '<p id="S:1">Call $RC("B:1") to reveal</p><div hidden id="S:2"></div>';
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => <main dangerouslySetInnerHTML={{ __html: userMarkup }} />,
		});

		const html = await renderPage(await createRenderer(), Page);

		expect(html).toContain(userMarkup);
	});

	it('still renders a lazy component that settles within the render time limit', async () => {
		const LazyContent = lazyAfterTick(() => () => <p>within limit</p>);
		const Page = eco.page<Record<string, unknown>, JSX.Element>({
			integration: 'react',
			render: () => (
				<main>
					<Suspended>
						<LazyContent />
					</Suspended>
				</main>
			),
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		try {
			const html = await renderPage(await createRenderer(undefined, { renderTimeoutMs: 500 }), Page);

			expect(html).toContain('<p>within limit</p>');
			expect(html).not.toContain(FALLBACK);
			expect(warn).not.toHaveBeenCalled();
		} finally {
			warn.mockRestore();
		}
	});
});

import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { eco, type EcoComponent, type EcoPageFile, type HtmlTemplateProps } from '@ecopages/core';
import type { AssetProcessingService } from '@ecopages/core/integration/build';
import { createDeferredIntegrationPlugin, createTestAppConfig } from '@ecopages/testing';
import { Suspense, use, useId, type ComponentType, type JSX, type ReactNode } from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { PAGE_ROOT_SCRIPT_ID } from '../hydration/page-root-id.ts';
import { requireAppRuntime } from '@ecopages/core/integration';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import {
	CLOSING_FRAMES_MS,
	RENDER_TIME_LIMIT_MS,
} from '../../../../core/src/route-renderer/orchestration/streaming/render-lifetime.ts';
import { ReactRenderer, type ReactRendererConfig } from '../render/react-renderer.ts';

const testDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'react-streaming-')));
const FILE = path.join(testDir, 'src/pages/report.tsx');

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

afterAll(() => rmSync(testDir, { recursive: true, force: true }));

const ReactDocument = ({ children }: HtmlTemplateProps<ReactNode>) => (
	<html>
		<body>{children}</body>
	</html>
);

class TestReactRenderer extends ReactRenderer {
	get config() {
		return this.appConfig;
	}

	htmlTemplate: ComponentType<HtmlTemplateProps<ReactNode>> = ReactDocument;

	protected override async getHtmlTemplate() {
		return this.htmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;
	}

	protected override async resolveDependencies() {
		return [];
	}
}

async function createRenderer(reactConfig?: ReactRendererConfig) {
	const renderer = new TestReactRenderer({
		appConfig: await createTestAppConfig({
			rootDir: testDir,
			integrations: [
				createDeferredIntegrationPlugin({
					renderComponent: async ({ props, children }) => {
						if (props.label === 'failing') throw new Error('widget failed');
						const content = props.label === 'dropping' ? '' : (children ?? '');
						return {
							html: `<b>${props.label ?? ''}${content}</b>`,
							canAttachAttributes: true,
							integrationName: 'deferred',
						};
					},
				}),
			],
		}),
		assetResolver: { processDependencies: vi.fn(async () => []) } as unknown as AssetProcessingService,
		reactConfig,
	});
	vi.spyOn(renderer.hydrationAssetService, 'createPageBrowserGraphDependencies').mockResolvedValue([]);
	return renderer;
}

const identity = (name: string, integration = 'react') => ({
	id: name,
	file: name === 'report' ? FILE : path.join(testDir, `src/${name}.tsx`),
	integration,
});

const ForeignWidget = eco.component<{ label: string }, string>({
	identity: identity('widget', 'deferred'),
	integration: 'deferred',
	render: () => '',
}) as unknown as ComponentType<{ label: string }>;

function page(render: () => ReactNode, options: { layout?: object; stream?: boolean; foreign?: boolean } = {}) {
	const { layout, stream = true, foreign } = options;
	return eco.page<object, ReactNode>({
		identity: identity('report'),
		integration: 'react',
		cache: 'dynamic',
		stream,
		render,
		...(layout && { layout: layout as never }),
		...(foreign && { dependencies: { components: [ForeignWidget as never] } }),
	});
}

async function execute(renderer: ReactRenderer, Page: object, nonce?: string) {
	const { body } = await renderer.execute({
		file: FILE,
		pageModule: { default: Page } as unknown as EcoPageFile,
		request: new Request('http://localhost/report'),
		nonce,
	});
	return body as BodyInit;
}

const read = async (body: BodyInit) => await new Response(body).text();

function slow() {
	const { promise, resolve } = Promise.withResolvers<void>();
	const Slow = ({ children }: { children?: ReactNode }) => (
		<Suspense fallback={<i>loading</i>}>
			<Waiting>{children}</Waiting>
		</Suspense>
	);
	const Waiting = ({ children }: { children?: ReactNode }) => {
		use(promise);
		return children;
	};
	return { Slow, open: () => setTimeout(resolve, 5) };
}

const ForeignLayout = eco.layout<string>({
	identity: identity('shell', 'deferred'),
	integration: 'deferred',
	render: () => '',
});

describe('a streamed React Page', () => {
	it('sends the shell and then the late content, with the Foreign Children of both', async () => {
		const { Slow, open } = slow();
		const Layout = eco.layout<JSX.Element>({
			identity: identity('layout'),
			integration: 'react',
			dependencies: { components: [ForeignWidget as never] },
			render: ({ children }) => (
				<main>
					<ForeignWidget label="shell" />
					{children as ReactNode}
				</main>
			),
		});
		const Page = page(
			() => (
				<Slow>
					<ForeignWidget label="late" />
				</Slow>
			),
			{ layout: Layout, foreign: true },
		);
		const body = (await execute(
			await createRenderer({ forceBrowserGraph: true }),
			Page,
		)) as ReadableStream<Uint8Array>;

		expect(body).toBeInstanceOf(ReadableStream);
		const reader = body.getReader();
		const shell = new TextDecoder().decode((await reader.read()).value);
		expect(shell).toMatch(/<main><eco-foreign-subtree[^>]*><b>shell<\/b><\/eco-foreign-subtree>.*<i>loading<\/i>/);
		expect(shell).not.toContain('<b>late</b>');

		open();
		let late = '';
		const decoder = new TextDecoder();
		for (let part = await reader.read(); !part.done; part = await reader.read()) late += decoder.decode(part.value);
		expect(late).toMatch(/<eco-foreign-subtree[^>]*><b>late<\/b><\/eco-foreign-subtree>/);
		expect(late).toContain('$RC("eco-1B:0","eco-1S:0")');
		expect(late).toMatch(/<\/body><\/html>$/);
	});

	it('names the ids of the Page for the browser, once and only when the Page hydrates', async () => {
		const Page = page(() => <p id={useId()} />);
		const script = `<script id="${PAGE_ROOT_SCRIPT_ID}" type="application/json">"eco-1"</script>`;

		const hydrating = await read(await execute(await createRenderer({ forceBrowserGraph: true }), Page));
		const plain = await read(await execute(await createRenderer(), Page));

		expect(hydrating).toContain('<p id="_eco-1');
		expect(hydrating.split(script)).toHaveLength(2);
		expect(plain).not.toContain(PAGE_ROOT_SCRIPT_ID);
	});

	it('streams the content of the Html template beside the content of the Page', async () => {
		const [inPage, inDocument] = [slow(), slow()];
		const renderer = await createRenderer();
		renderer.htmlTemplate = ({ children }) => (
			<html>
				<body>
					{children}
					<inDocument.Slow>
						<p>footer</p>
					</inDocument.Slow>
				</body>
			</html>
		);
		const reading = execute(
			renderer,
			page(() => (
				<inPage.Slow>
					<p>content</p>
				</inPage.Slow>
			)),
		).then(read);
		inPage.open();
		inDocument.open();

		const html = await reading;

		expect(html).toMatch(/<div hidden id="eco-1S:0"><p>content<\/p><\/div>/);
		expect(html).toMatch(/<div hidden id="eco-2S:0"><p>footer<\/p><\/div>/);
		expect(html.match(/<\/body><\/html>/g)).toHaveLength(1);
		expect(html).not.toContain('__ECO_RAW_HTML_CHILD');
	});

	it('streams in a Layout of another Integration when the Page does not hydrate', async () => {
		const { Slow, open } = slow();
		open();
		const Page = page(
			() => (
				<Slow>
					<p>late</p>
				</Slow>
			),
			{ layout: ForeignLayout },
		);

		const html = await read(await execute(await createRenderer(), Page));

		expect(html).toContain('<i>loading</i>');
		expect(html).toContain('<div hidden id="eco-1S:0"><p>late</p></div>');
	});

	it('fails in a Layout of another Integration when the Page hydrates, and names the Layout', async () => {
		const renderer = await createRenderer({ forceBrowserGraph: true });

		await expect(
			execute(
				renderer,
				page(() => null, { layout: ForeignLayout }),
			),
		).rejects.toThrow(path.join(testDir, 'src/shell.tsx'));
		await expect(
			execute(
				renderer,
				page(() => null, { layout: ForeignLayout, stream: false }),
			),
		).resolves.toBeDefined();
	});

	it('rejects with what the Page throws before the shell is ready', async () => {
		const error = new Error('no such report');
		const Page = page(() => {
			throw error;
		});

		await expect(execute(await createRenderer(), Page)).rejects.toMatchObject({ cause: error });
	});
});

const ForeignFrame = ForeignWidget as ComponentType<{ label: string; children?: ReactNode }>;

/** A React Layout that renders `render(children)`, and may render the foreign frame. */
const reactLayout = (name: string, render: (children: ReactNode) => JSX.Element) =>
	eco.layout<JSX.Element>({
		identity: identity(name),
		integration: 'react',
		dependencies: { components: [ForeignWidget as never] },
		render: ({ children }) => render(children as ReactNode),
	});

/** The messages of the Layouts `renderer` reports for not rendering their children. */
function collectMissingLayouts(renderer: ReactRenderer): () => string[] {
	const report = vi.spyOn(
		renderer as unknown as { onLayoutChildrenNotRendered: (error: Error) => void },
		'onLayoutChildrenNotRendered',
	);
	return () => report.mock.calls.map(([error]) => error.message);
}

describe.each(['streamed', 'finished', 'static'] as const)('a React Layout around a Page in %s HTML', (mode) => {
	const createModeRenderer = async () => {
		const renderer = await createRenderer();
		requireAppRuntime(renderer.config).staticGenerationActive = mode === 'static';
		return { renderer, missing: collectMissingLayouts(renderer) };
	};
	const options = { stream: mode === 'streamed', foreign: true };

	it('is not reported when a Foreign Component renders its children', async () => {
		const { renderer, missing } = await createModeRenderer();
		const Layout = reactLayout('framed', (children) => (
			<main>
				<ForeignFrame label="frame">{children}</ForeignFrame>
			</main>
		));

		const html = await read(
			await execute(
				renderer,
				page(() => <p>content</p>, { ...options, layout: Layout }),
			),
		);

		expect(html).toContain('<b>frame<p>content</p></b>');
		expect(missing()).toEqual([]);
	});

	it('is not reported when a Foreign Component around an inner Layout does', async () => {
		const { renderer, missing } = await createModeRenderer();
		const Outer = reactLayout('outer', (children) => <ForeignFrame label="outer">{children}</ForeignFrame>);
		const Inner = reactLayout('inner', (children) => (
			<main>
				<ForeignFrame label="inner">{children}</ForeignFrame>
			</main>
		));

		const html = await read(
			await execute(
				renderer,
				page(() => <p>content</p>, { ...options, layout: [Outer, Inner] }),
			),
		);

		expect(html).toContain('<b>outer<main><b>inner<p>content</p></b></main></b>');
		expect(missing()).toEqual([]);
	});

	it('is not reported when its children render in a Foreign Component of late content', async () => {
		const { renderer, missing } = await createModeRenderer();
		const { Slow, open } = slow();
		const Layout = reactLayout('late', (children) => (
			<main>
				<Slow>
					<ForeignFrame label="frame">{children}</ForeignFrame>
				</Slow>
			</main>
		));
		open();

		const html = await read(
			await execute(
				renderer,
				page(() => <p>content</p>, { ...options, layout: Layout }),
			),
		);

		expect(html).toContain('<b>frame<p>content</p></b>');
		expect(missing()).toEqual([]);
	});

	it('is reported when it drops its children, by the innermost Layout that rendered', async () => {
		const { renderer, missing } = await createModeRenderer();
		const Outer = reactLayout('outer', (children) => <ForeignFrame label="outer">{children}</ForeignFrame>);
		const Dropping = reactLayout('dropping', () => <main>sign in</main>);
		const rendering = execute(
			renderer,
			page(() => <p>content</p>, { ...options, layout: [Outer, Dropping] }),
		).then(read);

		if (mode === 'static') await expect(rendering).rejects.toThrow(/dropping/);
		else expect(await rendering).toContain('<main>sign in</main>');
		expect(missing()).toEqual([expect.stringContaining('Layout dropping')]);
	});

	describe.each(['at once', 'late', 'suspended'])('with its children in a Foreign Component %s', (place) => {
		const renderWith = async (label: string) => {
			const { renderer, missing } = await createModeRenderer();
			const { Slow, open } = slow();
			const { promise, resolve } = Promise.withResolvers<void>();
			const frame = (children: ReactNode) => <ForeignFrame label={label}>{children}</ForeignFrame>;
			const Outer = reactLayout('outer', (children) => (
				<main>{place === 'late' ? <Slow>{frame(children)}</Slow> : frame(children)}</main>
			));
			const Inner = reactLayout('inner', (children) => <section>{children}</section>);
			open();
			setTimeout(resolve, 5);
			const Page = page(
				() => {
					if (place === 'suspended') use(promise);
					return <p>content</p>;
				},
				{ ...options, layout: [Outer, Inner] },
			);
			return { rendering: execute(renderer, Page).then(read), missing };
		};

		it('is reported when that component drops them, by the Layout around it', async () => {
			const { rendering, missing } = await renderWith('dropping');

			if (mode === 'static') await expect(rendering).rejects.toThrow(/Layout outer/);
			else expect(await rendering).toContain('<b>dropping</b>');
			expect(missing()).toEqual([expect.stringContaining('Layout outer')]);
		});

		it('is not reported when it renders them, and the mark is not in the HTML', async () => {
			const { rendering, missing } = await renderWith('keeping');

			const html = await rendering;

			expect(html).toContain('<b>keeping<section><p>content</p></section></b>');
			expect(html).not.toContain('eco-react-tier');
			expect(missing()).toEqual([]);
		});
	});
});

describe('a Foreign Component that fails in late content', () => {
	/** The Page whose first boundary holds `content`, and whose second one settles behind it. */
	async function renderBeside(content: ReactNode, layout?: object) {
		const renderer = await createRenderer();
		const missing = collectMissingLayouts(renderer);
		const error = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const [first, nested, last] = [slow(), slow(), slow()];
		first.open();
		setTimeout(nested.open, 15);
		setTimeout(last.open, 30);
		const Page = page(
			() => (
				<main>
					<first.Slow>
						{content}
						<nested.Slow>nested</nested.Slow>
					</first.Slow>
					<last.Slow>
						<p>last</p>
					</last.Slow>
				</main>
			),
			{ foreign: true, layout },
		);
		return { reading: execute(renderer, Page).then(read), missing, error };
	}

	it('loses only its own boundary when it throws at once', async () => {
		const { reading, missing, error } = await renderBeside(<ForeignWidget label="failing" />);

		const html = await reading;

		expect(html).not.toContain('nested');
		expect(html).toMatch(/<div hidden id="eco-1S:[0-9a-f]+"><p>last<\/p><\/div><script>\$RC\("eco-1B:1"/);
		expect(html).toContain('$RC=function');
		expect(html).toMatch(/<\/body><\/html>$/);
		expect(error).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.stringContaining('widget failed'));
		expect(missing()).toEqual([]);
	});

	it('loses only its own boundary when its children wait outside every boundary until the time limit', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const never = new Promise<void>(() => {});
		const Never = () => {
			use(never);
			return null;
		};
		const { reading } = await renderBeside(
			<ForeignFrame label="frame">
				<Never />
			</ForeignFrame>,
		);

		await vi.advanceTimersByTimeAsync(50);
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS + CLOSING_FRAMES_MS - 100);
		const html = await reading;

		expect(html).toMatch(/"><p>last<\/p><\/div><script>\$RC\("eco-1B:1"/);
		expect(html).toMatch(/<\/body><\/html>$/);
		expect(warn).toHaveBeenCalledOnce();
	});

	it('is not reported for a Layout that still waits before its children at the time limit', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const { Slow } = slow();
		const Layout = reactLayout('waiting', (children) => (
			<main>
				<Slow>{children}</Slow>
			</main>
		));
		const { reading, missing } = await renderBeside(null, Layout);

		await vi.advanceTimersByTimeAsync(50);
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS + CLOSING_FRAMES_MS);

		expect(await reading).toMatch(/<\/body><\/html>$/);
		expect(missing()).toEqual([]);
	});

	it('does not make the Layout around it a Layout that dropped its children', async () => {
		const { Slow, open } = slow();
		const Layout = reactLayout('late', (children) => (
			<main>
				<Slow>
					<ForeignFrame label="failing">{children}</ForeignFrame>
				</Slow>
			</main>
		));
		open();
		const { reading, missing, error } = await renderBeside(null, Layout);

		expect(await reading).toMatch(/<\/body><\/html>$/);
		expect(missing()).toEqual([]);
		expect(error).toHaveBeenCalledOnce();
	});
});

describe('the time limit of React children in a Foreign Component', () => {
	const NEVER = new Promise<void>(() => {});
	const Never = () => {
		use(NEVER);
		return null;
	};
	const pageAround = (Outer: ComponentType<{ children?: ReactNode }>, content: ReactNode, stream: boolean) =>
		page(
			() => (
				<main>
					<Outer>
						<ForeignFrame label="frame">
							<Suspense fallback={<em>nested fallback</em>}>{content}</Suspense>
						</ForeignFrame>
					</Outer>
				</main>
			),
			{ stream, foreign: true },
		);
	/** A boundary that settles later than `renderTimeoutMs`, whose content then waits a little too. */
	const lateContent = () => {
		const [outer, inner] = [slow(), slow()];
		setTimeout(outer.open, 80);
		setTimeout(inner.open, 100);
		return { Outer: outer.Slow, content: <inner.Slow>nested content</inner.Slow> };
	};

	it('is not renderTimeoutMs in a streamed Page', async () => {
		const { Outer, content } = lateContent();

		const html = await read(
			await execute(await createRenderer({ renderTimeoutMs: 40 }), pageAround(Outer, content, true)),
		);

		expect(html).toContain('nested content');
	});

	it('is what is left of renderTimeoutMs in a finished Page', async () => {
		const Direct = ({ children }: { children?: ReactNode }) => children;
		const { promise, resolve } = Promise.withResolvers<void>();
		setTimeout(resolve, 100);
		const Waiting = () => {
			use(promise);
			return 'nested content';
		};

		const html = await read(
			await execute(await createRenderer({ renderTimeoutMs: 40 }), pageAround(Direct, <Waiting />, false)),
		);

		expect(html).toContain('nested fallback');
		expect(html).not.toContain('nested content');
	});

	it.each(['the shell', 'late content'])(
		'ends with the time limit of core in %s of a streamed Page',
		async (place) => {
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
			const { Slow, open } = slow();
			const Direct = ({ children }: { children?: ReactNode }) => children;
			const Outer = place === 'the shell' ? Direct : Slow;
			open();
			let ended = false;
			const reading = execute(
				await createRenderer({ renderTimeoutMs: 60_000 }),
				pageAround(Outer as ComponentType<{ children?: ReactNode }>, <Never />, true),
			)
				.then(read)
				.finally(() => (ended = true));

			await vi.advanceTimersByTimeAsync(9_900);
			expect(ended).toBe(false);
			await vi.advanceTimersByTimeAsync(700);
			const html = await reading;

			expect(html).toContain('<b>frame');
			expect(html).toContain('nested fallback');
			expect(html).toMatch(/<\/html>$/);
		},
	);
});

describe('finished React HTML', () => {
	it('keeps an author script that starts like the replay script of React without a nonce', async () => {
		const script = 'addEventListener("submit",function(a){if(!a.defaultPrevented)track(a)})';
		const Page = page(
			() => (
				<>
					<script dangerouslySetInnerHTML={{ __html: script }} />
					<form action={() => {}} />
					<script dangerouslySetInnerHTML={{ __html: script }} />
				</>
			),
			{ stream: false },
		);

		const html = await read(await execute(await createRenderer(), Page, 'abc123'));

		expect(html.split(`<script>${script}</script>`)).toHaveLength(3);
		expect(html.match(/<script nonce="abc123">/g)).toHaveLength(1);
		expect(html).toMatch(/<script nonce="abc123">(?:(?!<\/script>).)*\$\$reactFormReplay/);
	});

	it('has the nonce on the script that replays a form submitted before hydration', async () => {
		const Page = page(() => <form action={() => {}} />, { stream: false });

		const html = await read(await execute(await createRenderer(), Page, 'abc123'));

		expect(html).toContain('<script nonce="abc123">addEventListener("submit"');
	});
});

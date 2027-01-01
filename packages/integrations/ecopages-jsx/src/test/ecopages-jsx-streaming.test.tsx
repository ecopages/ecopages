/** @jsxImportSource @ecopages/jsx */
import '@ecopages/radiant/server/radiant-element-ssr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	eco,
	type EcoComponent,
	type EcoFunctionComponent,
	type EcoPageFile,
	type HtmlTemplateProps,
} from '@ecopages/core';
import { createIntegrationRenderer } from '@ecopages/core/integration';
import { Loading, type JsxRenderable } from '@ecopages/jsx';
import * as jsxRuntime from '@ecopages/jsx/jsx-runtime';
import { evaluate } from '@mdx-js/mdx';
import { RadiantElement } from '@ecopages/radiant/core/radiant-element';
import { createRenderId } from '@ecopages/radiant/helpers/create-render-id';
import { createStringMarkupIntegration, createTestAppConfig, createTestIntegration } from '@ecopages/testing';
import { createRenderContext } from '../../../../core/src/adapters/shared/runtime/render-context.ts';
import { setResolvedLazyTriggers } from '../../../../core/src/eco/component-internal-state.ts';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import { RENDER_TIME_LIMIT_MS } from '../../../../core/src/route-renderer/orchestration/streaming/render-lifetime.ts';
import { normalizeMdxPageModule } from '../ecopages-jsx-mdx.ts';
import { createEcopagesJsxRenderer } from '../ecopages-jsx-renderer.ts';
import { EcopagesJsxPlugin } from '../ecopages-jsx.plugin.ts';

const { rootDir } = await createTestAppConfig();
const identity = (id: string, integration = 'ecopages-jsx') => ({
	id,
	file: `${rootDir}/src/${id}.tsx`,
	integration,
});

function htmlComponent(render: (props: HtmlTemplateProps) => JsxRenderable): EcoComponent<HtmlTemplateProps> {
	const component = render as unknown as EcoComponent<HtmlTemplateProps>;
	component.config = { integration: 'ecopages-jsx', identity: identity('html') };
	return component;
}

const htmlTemplate = htmlComponent(({ children }) => (
	<html>
		<body>{children as JsxRenderable}</body>
	</html>
));

/** Replaces the Html template for one test. */
let template: EcoComponent<HtmlTemplateProps> | undefined;

class StreamingTestRenderer extends createEcopagesJsxRenderer({ radiantSsrEnabled: true }) {
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return template ?? htmlTemplate;
	}

	protected override async resolveDependencies(): Promise<[]> {
		return [];
	}
}

class LateGreeting extends RadiantElement {
	override render() {
		return <span>{`hello ${this.getAttribute('data-name')}`}</span>;
	}
}
customElements.define('ejsx-late-greeting', LateGreeting);

class LabelledField extends RadiantElement {
	private readonly inputId = createRenderId();

	override render() {
		return <input id={this.inputId} />;
	}
}
customElements.define('ejsx-labelled-field', LabelledField);

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'ejsx-late-greeting': { 'data-name': string; children?: JsxRenderable };
		'ejsx-labelled-field': { children?: JsxRenderable };
	}
}

/** Another Integration, whose renders go on after the time limit, as a finished Kita render does. */
const UnlimitedRenderer = createIntegrationRenderer('unlimited', {
	renderComponent: async ({ component, props }) => ({
		html: await (component as unknown as (props: object) => Promise<string>)(props),
		canAttachAttributes: true,
		integrationName: 'unlimited',
	}),
});

async function createRenderer() {
	const appConfig = await createTestAppConfig({
		integrations: [
			new EcopagesJsxPlugin(),
			createStringMarkupIntegration(),
			createTestIntegration({
				name: 'unlimited',
				extensions: ['.unlimited.tsx'],
				renderer: UnlimitedRenderer,
			}),
		],
	});
	return new StreamingTestRenderer({
		appConfig,
		assetResolver: { processDependencies: async () => [] } as never,
		resolvedIntegrationDependencies: [],
	});
}

const page = (render: () => JsxRenderable | Promise<JsxRenderable>, options: Record<string, unknown> = {}) =>
	eco.page({
		integration: 'ecopages-jsx',
		identity: identity('page'),
		cache: 'dynamic',
		stream: true,
		render: render as () => string,
		...options,
	} as Parameters<typeof eco.page>[0]) as unknown as EcoComponent;

const layout = (render: (props: { children: JsxRenderable }) => JsxRenderable) =>
	eco.layout({
		integration: 'ecopages-jsx',
		identity: identity('layout'),
		render: render as unknown as () => string,
	} as Parameters<typeof eco.layout>[0]) as unknown as EcoComponent;

/** A component of another Integration, which wraps the children it receives. */
const card = eco.component({
	integration: 'string',
	identity: identity('card', 'string'),
	render: ({ children }: { children?: string }) => `<article>${children ?? 'card'}</article>`,
}) as unknown as (props: { children?: JsxRenderable }) => JsxRenderable;

const Card = card;

const gate = () => Promise.withResolvers<string>();

const Late = async ({ content }: { content: Promise<string> | string }) => <p>{await content}</p>;

const never = new Promise<string>(() => {});

/** `request: null` renders as a build does, with no request. */
async function execute(
	Page: EcoComponent,
	request: Request | null = new Request('http://localhost/page'),
	nonce?: string,
	signal?: AbortSignal,
) {
	const renderer = await createRenderer();
	return await renderer.execute({
		file: identity('page').file,
		pageModule: { default: Page } as unknown as EcoPageFile,
		request: request ?? undefined,
		nonce,
		signal,
	});
}

async function stream(Page: EcoComponent, nonce?: string) {
	const { body } = await execute(Page, undefined, nonce);
	expect(body).toBeInstanceOf(ReadableStream);
	const reader = (body as ReadableStream<Uint8Array>).getReader();
	const decoder = new TextDecoder();
	const next = async () => {
		const { done, value } = await reader.read();
		return done ? undefined : decoder.decode(value);
	};
	const rest = async () => {
		let html = '';
		for (let chunk = await next(); chunk !== undefined; chunk = await next()) html += chunk;
		return html;
	};
	return { next, rest, cancel: () => reader.cancel() };
}

async function finished(Page: EcoComponent): Promise<string> {
	const { body } = await execute(Page, null);
	return await new Response(body as BodyInit).text();
}

function lazyComponent(triggerId: string, render: () => JsxRenderable): () => JsxRenderable {
	const component = eco.component({
		integration: 'ecopages-jsx',
		identity: identity(triggerId),
		render: render as never,
	} as Parameters<typeof eco.component>[0]) as unknown as EcoComponent;
	setResolvedLazyTriggers(component.config!, [{ triggerId, rules: [] }] as never);
	return component as unknown as () => JsxRenderable;
}

/** The late content of one response, as `[boundary id, html]` in the order it arrived. */
const lateContent = (html: string) =>
	[...html.matchAll(/<template data-for="([^"]+)">([\s\S]*?)<\/template><script/g)].map(([, id, content]) => [
		id,
		content,
	]);

const spyOnLogger = () => ({
	error: vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger),
	warn: vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger),
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	template = undefined;
});

describe('a streamed Ecopages JSX Page', () => {
	it('sends the fallback first, then the content with the script that puts it in place', async () => {
		const content = gate();
		const response = await stream(
			page(() => (
				<main>
					<Loading fallback="Loading">
						<Late content={content.promise} />
					</Loading>
				</main>
			)),
		);

		const shell = await response.next();

		expect(shell).toMatch(/<main><template id="eco-[\w-]+b0"><\/template>Loading<template id="\/eco-[\w-]+b0">/);
		expect(shell).not.toContain('</body>');
		content.resolve('Ready');
		expect(await response.rest()).toMatch(
			/^<template data-for="(eco-[\w-]+b0)"><p>Ready<\/p><\/template><script>\(self\.\$jsxReveal[\s\S]*\("\1"\)<\/script><\/body><\/html>$/,
		);
	});

	it('sends a nested boundary that settled first after the content that holds it', async () => {
		const outer = gate();
		const inner = gate();
		const response = await stream(
			page(() => (
				<Loading fallback="outer">
					<Late content={outer.promise} />
					<Loading fallback="inner">
						<Late content={inner.promise} />
					</Loading>
				</Loading>
			)),
		);
		await response.next();

		inner.resolve('inner content');
		await new Promise((resolve) => setTimeout(resolve, 5));
		outer.resolve('outer content');
		const html = await response.rest();

		expect(html.indexOf('outer content')).toBeGreaterThan(-1);
		expect(html.indexOf('inner content')).toBeGreaterThan(html.indexOf('outer content'));
	});

	it('gives the boundaries of the Page, the Layout and the Html template their own ids', async () => {
		const content = gate();
		const late = (name: string) => (
			<Loading fallback={name}>
				<Late content={content.promise.then(() => `from ${name}`)} />
			</Loading>
		);
		template = htmlComponent(({ children }) => (
			<html>
				<body>
					{children as JsxRenderable}
					{late('html')}
				</body>
			</html>
		));
		const response = await stream(
			page(() => late('page'), {
				layout: layout(({ children }) => (
					<div>
						{children}
						{late('layout')}
					</div>
				)),
			}),
		);

		await response.next();
		content.resolve('');
		const frames = lateContent(await response.rest());

		expect(frames.map(([, content]) => content).sort()).toEqual([
			'<p>from html</p>',
			'<p>from layout</p>',
			'<p>from page</p>',
		]);
		expect(new Set(frames.map(([id]) => id)).size).toBe(3);
	});

	it('server-renders a Radiant element inside late content', async () => {
		const content = gate();
		const Greeting = async () => <ejsx-late-greeting data-name={await content.promise} />;
		const response = await stream(
			page(() => (
				<Loading fallback="Loading">
					<Greeting />
				</Loading>
			)),
		);
		await response.next();

		content.resolve('Ada');

		expect(await response.rest()).toMatch(/<ejsx-late-greeting[^>]* data-name="Ada"[^>]*><span>hello Ada<\/span>/);
	});

	it('keeps concurrent requests apart when their content settles in the opposite order', async () => {
		const first = gate();
		const second = gate();
		const request = (content: Promise<string>) => {
			const Greeting = async () => <ejsx-late-greeting data-name={await content} />;
			return stream(
				page(() => (
					<Loading fallback="Loading">
						<Greeting />
					</Loading>
				)),
			);
		};
		const responses = await Promise.all([request(first.promise), request(second.promise)]);
		await Promise.all(responses.map((response) => response.next()));

		second.resolve('second');
		const secondHtml = await responses[1]!.rest();
		first.resolve('first');
		const firstHtml = await responses[0]!.rest();

		expect(secondHtml).toContain('<span>hello second</span>');
		expect(secondHtml).not.toContain('first');
		expect(firstHtml).toContain('<span>hello first</span>');
		expect(firstHtml).not.toContain('second');
	});

	it('replaces the fallback with the error view at the time limit and ends the document', async () => {
		const logger = spyOnLogger();
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const response = await stream(
			page(() => (
				<Loading fallback="Loading" error={<p>Unavailable</p>}>
					<Late content={never} />
				</Loading>
			)),
		);
		await response.next();

		const rest = response.rest();
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);
		const html = await rest;

		expect(lateContent(html).map(([, content]) => content)).toEqual(['<p>Unavailable</p>']);
		expect(html).toMatch(/<\/body><\/html>$/);
		expect(logger.warn).toHaveBeenCalledOnce();
		expect(logger.error).not.toHaveBeenCalled();
	});

	it('logs a failed boundary under the name of the Page and keeps its fallback', async () => {
		const logger = spyOnLogger();
		const content = gate();
		const response = await stream(
			page(() => (
				<Loading fallback="Loading">
					<Late content={content.promise} />
				</Loading>
			)),
		);
		await response.next();

		content.reject(new Error('boom'));
		const html = await response.rest();

		expect(lateContent(html)).toEqual([]);
		expect(logger.error.mock.calls[0]?.[0]).toContain('src/page.tsx');
	});

	it('neither logs nor leaves a rejection unhandled after the client disconnects', async () => {
		const logger = spyOnLogger();
		const content = gate();
		const response = await stream(
			page(() => (
				<Loading fallback="Loading">
					<Late content={content.promise} />
				</Loading>
			)),
		);
		await response.next();

		await response.cancel();
		content.reject(new Error('boom'));
		await new Promise((resolve) => setTimeout(resolve, 10));

		expect(logger.error).not.toHaveBeenCalled();
	});

	it('leaves no rejection unhandled when the Layout throws after the Page created a boundary', async () => {
		const logger = spyOnLogger();
		const content = gate();
		const response = execute(
			page(
				() => (
					<Loading fallback="Loading">
						<Late content={content.promise} />
					</Loading>
				),
				{
					layout: layout(() => {
						throw new Error('broken layout');
					}),
				},
			),
		);

		await expect(response).rejects.toThrow('broken layout');
		content.reject(new Error('boom'));
		await new Promise((resolve) => setTimeout(resolve, 10));

		expect(logger.error).not.toHaveBeenCalled();
	});

	it('puts the nonce on the reveal scripts', async () => {
		const content = gate();
		const response = await stream(
			page(() => (
				<Loading fallback="Loading">
					<Late content={content.promise} />
				</Loading>
			)),
			'abc123',
		);
		await response.next();

		content.resolve('Ready');

		expect(await response.rest()).toContain('<script nonce="abc123">');
	});

	it('keeps the lazy trigger on the element around a boundary', async () => {
		const content = gate();
		const Lazy = lazyComponent('lazy-around', () => (
			<section>
				<Loading fallback="Loading">
					<Late content={content.promise} />
				</Loading>
			</section>
		));
		const response = await stream(page(() => <Lazy />));

		expect(await response.next()).toContain('<section data-eco-trigger="lazy-around">');
		content.resolve('Ready');
		await response.rest();
	});
});

describe('a finished Ecopages JSX Page', () => {
	const Page = () =>
		page(
			() => (
				<main>
					<Loading fallback="Loading">
						<Late content={Promise.resolve('Ready')} />
					</Loading>
				</main>
			),
			{ cache: 'static', stream: false },
		);

	it('holds the content, with no fallback or reveal script', async () => {
		const html = await finished(Page());

		expect(html).toContain('<main><p>Ready</p></main>');
		expect(html).not.toContain('Loading');
		expect(html).not.toContain('<script');
	});

	it('waits for an async component outside a boundary', async () => {
		const Report = page(() => <Late content={Promise.resolve('Ready')} />, { cache: 'static', stream: false });

		expect(await finished(Report)).toContain('<p>Ready</p>');
	});

	it('gives the elements of the Page and of the Layout their own ids, the same in each build', async () => {
		const Fields = page(() => <ejsx-labelled-field />, {
			cache: 'static',
			stream: false,
			layout: layout(({ children }) => (
				<div>
					<ejsx-labelled-field />
					{children}
				</div>
			)),
		});
		const inputIds = (html: string) => [...html.matchAll(/<input[^>]* id="([^"]+)"/g)].map(([, id]) => id);

		const ids = inputIds(await finished(Fields));

		expect(ids).toHaveLength(2);
		expect(new Set(ids).size).toBe(2);
		expect(inputIds(await finished(Fields))).toEqual(ids);
	});

	it('fails with the reason of core when content outside every boundary waits past the time limit', async () => {
		spyOnLogger();
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const started = vi.fn();
		const Waiting = () => {
			started();
			return <Late content={never} />;
		};
		const failure = expect(finished(page(() => <Waiting />, { stream: false }))).rejects.toMatchObject({
			cause: { name: 'RenderTimeLimitError' },
		});

		await vi.waitFor(() => expect(started).toHaveBeenCalled());
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);

		await failure;
	});

	it('aborts a request-time render when the client leaves', async () => {
		const started = vi.fn();
		const Waiting = () => {
			started();
			return <Late content={never} />;
		};
		const client = new AbortController();
		const reason = new Error('left');
		const failure = expect(
			execute(
				page(() => <Waiting />, { stream: false }),
				undefined,
				undefined,
				client.signal,
			),
		).rejects.toMatchObject({ cause: reason });

		await vi.waitFor(() => expect(started).toHaveBeenCalled());
		client.abort(reason);

		await failure;
	});

	it('fails a build when a boundary fails, even with an error view', async () => {
		const Report = page(
			() => (
				<Loading fallback="Loading" error={<p>Unavailable</p>}>
					<Late content={Promise.reject(new Error('the data is missing'))} />
				</Loading>
			),
			{ cache: 'static', stream: false },
		);

		await expect(finished(Report)).rejects.toThrow('cannot be retried in the browser: the data is missing');
	});

	it('stops waiting at the time limit', async () => {
		spyOnLogger();
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const started = vi.fn();
		const Waiting = () => {
			started();
			return <Late content={never} />;
		};
		const response = execute(
			page(() => (
				<Loading fallback="Loading" error={<p>Unavailable</p>}>
					<Waiting />
				</Loading>
			)),
			new Request('http://localhost/page', { method: 'HEAD' }),
		);

		await vi.waitFor(() => expect(started).toHaveBeenCalled());
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);
		const { body } = await response;

		expect(await new Response(body as BodyInit).text()).toContain('<p>Unavailable</p>');
	});

	it('renders the Layout and the Html template after a boundary used up the time limit', async () => {
		spyOnLogger();
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const started = vi.fn();
		const Waiting = () => {
			started();
			return <Late content={never} />;
		};
		const boundary = (content: JsxRenderable) => (
			<Loading fallback="Loading" error={<p>Unavailable</p>}>
				{content}
			</Loading>
		);
		const response = execute(
			page(() => boundary(<Waiting />), {
				layout: layout(({ children }) => (
					<div>
						{children}
						{boundary(<Late content="ready in the layout" />)}
						{boundary(<Late content={never} />)}
					</div>
				)),
			}),
			new Request('http://localhost/page', { method: 'HEAD' }),
		);

		await vi.waitFor(() => expect(started).toHaveBeenCalled());
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);
		const { body } = await response;

		expect(await new Response(body as BodyInit).text()).toContain(
			'<div><p>Unavailable</p><p>ready in the layout</p><p>Unavailable</p></div>',
		);
	});

	it('puts content in place in the Html template', async () => {
		template = htmlComponent(({ children }) => (
			<html>
				<body>
					{children as JsxRenderable}
					<Loading fallback="Loading">
						<Late content="from html" />
					</Loading>
				</body>
			</html>
		));

		const html = await finished(page(() => <main />, { cache: 'static', stream: false }));

		expect(html).toContain('<main></main><p>from html</p></body>');
	});

	it('puts content in place in a partial view', async () => {
		const View = eco.component({
			integration: 'ecopages-jsx',
			identity: identity('view'),
			render: (() => (
				<Loading fallback="Loading">
					<Late content={Promise.resolve('Ready')} />
				</Loading>
			)) as never,
		} as Parameters<typeof eco.component>[0]) as unknown as EcoComponent;
		const renderer = await createRenderer();

		const { html } = await renderer.renderComponentWithForeignChildren({ component: View, props: {} });

		expect(html).toBe('<p>Ready</p>');
	});
});

describe('a Page whose render already used up the time limit', () => {
	/** A Foreign Child that renders when the test says so, after the Page's own render. */
	function slowForeignChild() {
		const release = Promise.withResolvers<void>();
		const started = vi.fn();
		const component = eco.component({
			integration: 'unlimited',
			identity: identity('slow', 'unlimited'),
			render: (async () => {
				started();
				await release.promise;
				return '<article>slow</article>';
			}) as never,
		} as Parameters<typeof eco.component>[0]);
		const Slow = component as unknown as () => JsxRenderable;

		const run = async (options: Record<string, unknown>, request: Request | null, content?: JsxRenderable) => {
			const response = execute(
				page(() => <Slow />, {
					dependencies: { components: [component] },
					...(content
						? {
								layout: layout(({ children }) => (
									<div>
										{children}
										<Loading fallback="Loading" error={<p>Unavailable</p>}>
											{content}
										</Loading>
									</div>
								)),
							}
						: {}),
					...options,
				}),
				request,
			);
			await vi.waitFor(() => expect(started).toHaveBeenCalled());
			await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);
			release.resolve();
			const { body } = await response;
			return await new Response(body as BodyInit).text();
		};

		return { run };
	}

	it.each([
		['ready content', <Late content="ready in the layout" />, '<p>ready in the layout</p>'],
		['pending content', <Late content={never} />, '<p>Unavailable</p>'],
	])('sends a later Layout with %s in place in a streamed Page', async (_name, content, expected) => {
		spyOnLogger();
		vi.useFakeTimers({ shouldAdvanceTime: true });

		const html = await slowForeignChild().run({}, new Request('http://localhost/page'), content);

		expect(html).toContain(`<article>slow</article>${expected}</div>`);
		expect(html).not.toContain('<template');
	});

	it('never starts the limit for a finished Page that waits for nothing of its own', async () => {
		const logger = spyOnLogger();
		vi.useFakeTimers({ shouldAdvanceTime: true });

		const html = await slowForeignChild().run({ cache: 'static', stream: false }, null);

		expect(html).toContain('<article>slow</article>');
		expect(logger.warn).not.toHaveBeenCalled();
	});
});

describe('other renders with a Loading', () => {
	const Reviews = () => (
		<Loading fallback="Loading">
			<Late content="Ready" />
		</Loading>
	);

	it('waits for it in an MDX Page', async () => {
		const mdx = await evaluate('# Reviews\n\n<Reviews />', {
			...jsxRuntime,
			useMDXComponents: () => ({ Reviews }),
		} as unknown as Parameters<typeof evaluate>[1]);
		const { default: Page } = normalizeMdxPageModule(identity('page').file, {
			default: mdx.default as never,
			config: { identity: identity('page') },
		});

		const html = await finished(Page as unknown as EcoComponent);

		expect(html).toContain('<h1>Reviews</h1>\n<p>Ready</p>');
	});

	it('waits for it in ctx.renderPartial(), and shows the error view at the time limit', async () => {
		spyOnLogger();
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const started = vi.fn();
		const Waiting = () => {
			started();
			return <Late content={never} />;
		};
		const View = eco.component({
			integration: 'ecopages-jsx',
			identity: identity('view'),
			render: (() => (
				<section>
					<Reviews />
					<Loading fallback="Loading" error={<p>Unavailable</p>}>
						<Waiting />
					</Loading>
				</section>
			)) as never,
		} as Parameters<typeof eco.component>[0]) as unknown as EcoComponent;
		const renderer = await createRenderer();
		const plugin = new EcopagesJsxPlugin();
		vi.spyOn(plugin, 'getRenderer').mockReturnValue(renderer as never);

		const response = createRenderContext({ integrations: [plugin] }).renderPartial(
			View as unknown as EcoFunctionComponent<object, string>,
			{},
		);
		await vi.waitFor(() => expect(started).toHaveBeenCalled());
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);

		expect(await (await response).text()).toBe('<section><p>Ready</p><p>Unavailable</p></section>');
	});
});

describe('children passed to a Foreign Child', () => {
	const boundary = () => (
		<Loading fallback="Loading">
			<Late content={Promise.resolve('Ready')} />
		</Loading>
	);
	const cases: Array<[string, () => JsxRenderable]> = [
		['a Loading', () => <Card>{boundary()}</Card>],
		['an async component', () => <Card>{<Late content="Ready" />}</Card>],
		[
			'several children, one a Loading',
			() => (
				<Card>
					<b>first</b>
					{boundary()}
				</Card>
			),
		],
		[
			'an element that holds a Loading',
			() => (
				<Card>
					<div>{boundary()}</div>
				</Card>
			),
		],
		[
			'a Loading with a key',
			() => (
				<Card>
					<Loading key="reviews" fallback="Loading">
						<Late content="Ready" />
					</Loading>
				</Card>
			),
		],
		['a Loading in a Set', () => <Card>{new Set([boundary()])}</Card>],
	];

	it.each(cases)('fails for %s with an error that names the Foreign Child', async (_name, render) => {
		for (const options of [{}, { cache: 'static', stream: false }]) {
			const Page = page(render, { ...options, dependencies: { components: [card] } });
			const run = 'stream' in options ? finished(Page) : execute(Page);

			await expect(run).rejects.toThrow(/src\/card\.tsx.*<Loading>/);
		}
	});

	it.each([
		['one child', () => <Card>{<b>only</b>}</Card>, '<article><b>only</b></article>'],
		[
			'several children',
			() => (
				<Card>
					<b>first</b>
					<i>second</i>
				</Card>
			),
			'<article><b>first</b><i>second</i></article>',
		],
	])('renders %s without a boundary, streamed and finished', async (_name, render, expected) => {
		const streamed = await stream(page(render, { dependencies: { components: [card] } }));
		const whole = await finished(
			page(render, { cache: 'static', stream: false, dependencies: { components: [card] } }),
		);

		expect(await streamed.rest()).toContain(expected);
		expect(whole).toContain(expected);
	});

	it('handles the rejection of a promise it refuses', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		const loadReviews = async (): Promise<JsxRenderable> => {
			await Promise.resolve();
			throw new Error('reviews are down');
		};
		try {
			const Page = page(() => <Card>{loadReviews() as unknown as JsxRenderable}</Card>, {
				dependencies: { components: [card] },
			});

			await expect(execute(Page)).rejects.toThrow(/src\/card\.tsx.*<Loading>/);
			await new Promise((resolve) => setTimeout(resolve, 10));

			expect(unhandled).not.toHaveBeenCalled();
		} finally {
			process.off('unhandledRejection', unhandled);
		}
	});

	it('does not start the work of a lazy thenable it refuses', async () => {
		const query = { then: vi.fn() };
		const Page = page(() => <Card>{query as unknown as JsxRenderable}</Card>, {
			dependencies: { components: [card] },
		});

		await expect(execute(Page)).rejects.toThrow(/src\/card\.tsx.*<Loading>/);

		expect(query.then).not.toHaveBeenCalled();
	});

	it('renders a Foreign Child inside late content', async () => {
		const content = gate();
		const Body = async () => (
			<div>
				<Card>{await content.promise}</Card>
			</div>
		);
		const response = await stream(
			page(
				() => (
					<Loading fallback="Loading">
						<Body />
					</Loading>
				),
				{ dependencies: { components: [card] } },
			),
		);
		await response.next();

		content.resolve('inside');

		expect(await response.rest()).toContain('<div><article>inside</article></div>');
	});

	it('still sends later content when a Foreign Child in late content fails', async () => {
		const error = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const Failing = eco.component({
			integration: 'string',
			identity: identity('failing', 'string'),
			render: () => {
				throw new Error('card failed');
			},
		}) as unknown as typeof card;
		const [first, last] = [gate(), gate()];
		const Lost = async () => (
			<div>
				{await first.promise}
				<Failing />
			</div>
		);
		const response = await stream(
			page(
				() => (
					<main>
						<Loading fallback="First">
							<Lost />
						</Loading>
						<Loading fallback="Last">
							<Late content={last.promise} />
						</Loading>
					</main>
				),
				{ dependencies: { components: [Failing] } },
			),
		);
		await response.next();

		first.resolve('lost');
		await new Promise((resolve) => setTimeout(resolve, 5));
		last.resolve('last content');
		const rest = await response.rest();

		expect(rest).toContain('last content');
		expect(rest).not.toContain('lost');
		expect(error).toHaveBeenCalledOnce();
	});
});

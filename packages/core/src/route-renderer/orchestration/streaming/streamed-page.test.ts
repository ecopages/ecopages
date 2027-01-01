import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeHttpRequestBridge } from '../../../adapters/node/http-request-bridge.ts';
import { eco } from '../../../eco/eco.ts';
import { HttpError } from '../../../errors/http-error.ts';
import { appLogger } from '../../../global/app-logger.ts';
import type { EcoComponent, EcoPageFile, HtmlTemplateProps } from '../../../types/contracts.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../../utils/app-runtime.ts';
import {
	createEnabledHmrManager,
	createStreamingApp,
	type TestBoundaryProps,
} from '../integration-renderer.test-fixtures.ts';
import { FINISHED_HTML_HEADER } from './finished-html-header.ts';
import { RouteDelivery } from './route-delivery.ts';
import { ClientDisconnectedError } from '../../../errors/client-disconnected-error.ts';
import { CLOSING_FRAMES_MS, RENDER_TIME_LIMIT_MS } from './render-lifetime.ts';

const FILE = path.resolve('/app/pages/report.tsx');
const NEVER = () => new Promise<never>(() => {});

type Render = (props: TestBoundaryProps & Record<string, any>) => string;

function identity(id: string, integration = 'streaming') {
	return { id, file: id === 'page' ? FILE : path.resolve(`/app/components/${id}.tsx`), integration };
}

function page(render: Render, options: Record<string, unknown> = {}) {
	return eco.page({
		integration: 'streaming',
		identity: identity('page'),
		cache: 'dynamic',
		stream: true,
		render: render as unknown as () => string,
		...options,
	} as Parameters<typeof eco.page>[0]) as unknown as EcoComponent;
}

function layout(id: string, render: Render, integration = 'streaming') {
	return eco.layout({
		integration,
		identity: identity(id, integration),
		render: render as unknown as () => string,
	} as Parameters<typeof eco.layout>[0]) as unknown as EcoComponent;
}

const foreignChild = eco.component({
	integration: 'other',
	identity: identity('foreign', 'other'),
	render: ({ label }: { label?: string }) => `<b>${label}</b>`,
}) as unknown as (props: { label: string }) => string;

const request = (headers?: Record<string, string>) => new Request('http://localhost/report', { headers });

type ExecuteOptions = {
	app?: ReturnType<typeof createStreamingApp>;
	request?: Request;
	nonce?: string;
	signal?: AbortSignal;
};

async function execute(Page: EcoComponent, options: ExecuteOptions = {}) {
	const { app = createStreamingApp(), ...routeOptions } = options;
	return await app.renderer().execute({
		file: FILE,
		pageModule: { default: Page } as unknown as EcoPageFile,
		request: request(),
		...routeOptions,
	});
}

function read(body: unknown) {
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

const stream = async (Page: EcoComponent, options?: ExecuteOptions) => read((await execute(Page, options)).body);

const spyOnLogger = () => ({
	error: vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger),
	warn: vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger),
});

afterEach(() => {
	vi.useRealTimers();
});

describe('a streamed Page', () => {
	it('sends the head, Layout and fallback before the boundary settles, then the content', async () => {
		const content = Promise.withResolvers<string>();
		const Page = page(({ boundary }) => `<main>${boundary(() => content.promise)}</main>`, {
			layout: layout('layout', ({ children }) => `<nav></nav>${children}`),
		});

		const response = await stream(Page);
		const shell = await response.next();

		expect(shell).toMatch(/^<!DOCTYPE html><html><head><title>Test<\/title>.*<nav><\/nav><main>.*Loading/s);
		expect(shell).not.toContain('</body>');
		content.resolve('<p>Ready</p>');
		expect(await response.rest()).toMatch(
			/^<template data-for="b-[\w-]+"><p>Ready<\/p><\/template><script>\$reveal\("b-[\w-]+"\)<\/script><\/body><\/html>$/,
		);
	});

	it('sends boundaries as they settle, each for its own placeholder', async () => {
		const first = Promise.withResolvers<string>();
		const Page = page(({ boundary }) => `${boundary(() => first.promise)}${boundary(() => 'second')}`);

		const response = await stream(Page);
		await response.next();

		expect(await response.next()).toMatch(/-1">second</);
		first.resolve('first');
		expect(await response.rest()).toMatch(/-0">first</);
	});

	it('sends a nested boundary after the frame that holds its fallback', async () => {
		const Page = page(({ boundary }) => boundary(async (_signal, nested) => `outer ${nested(() => 'inner')}`));

		const html = await (await stream(Page)).rest();

		expect(html.indexOf('>outer ')).toBeGreaterThan(-1);
		expect(html.indexOf('>inner<')).toBeGreaterThan(html.indexOf('>outer '));
	});

	it('sends a frame that only carries a script, and keeps table rows as they are', async () => {
		const Page = page(({ boundary, script }) => {
			script('data()');
			return `<table><tbody>${boundary(() => '<tr><td>42</td></tr>')}</tbody></table>`;
		});

		const html = await (await stream(Page)).rest();

		expect(html).toContain('<script>data()</script>');
		expect(html).toContain('"><tr><td>42</td></tr></template>');
	});

	it('server-renders the custom elements in late content', async () => {
		const Page = page(({ boundary }) => boundary(() => '<x-el></x-el>'), {
			dependencies: { scripts: [{ src: './el.script.ts', ssr: true }] },
		});

		const html = await (await stream(Page)).rest();

		expect(html).toContain('<x-el><template shadowrootmode="open">ssr</template></x-el></template>');
	});

	it('gives each of two concurrent requests its own Foreign Child in late content', async () => {
		const app = createStreamingApp();
		const gates = { a: Promise.withResolvers<void>(), b: Promise.withResolvers<void>() };
		const render = (label: 'a' | 'b') =>
			page(
				({ boundary }) =>
					boundary(async () => {
						await gates[label].promise;
						return `${foreignChild({ label })}`;
					}),
				{ dependencies: { components: [foreignChild] } },
			);

		const [a, b] = await Promise.all([stream(render('a'), { app }), stream(render('b'), { app })]);
		const restA = a.rest();
		const restB = b.rest();
		gates.b.resolve();
		gates.a.resolve();

		expect(await restA).toContain('"><other-owner><b>a</b></other-owner></template>');
		expect(await restB).toContain('"><other-owner><b>b</b></other-owner></template>');
	});

	it('streams a Page its Integration composes with its Layouts, with the Foreign Children of both', async () => {
		const app = createStreamingApp({
			composePage: ({ page, layouts }) => ({
				component: ((props: TestBoundaryProps) =>
					layouts.reduceRight(
						(children, { component }) =>
							(component as unknown as Render)({ ...props, children } as Parameters<Render>[0]),
						(page.component as unknown as Render)({ ...page.props, ...props }),
					)) as unknown as EcoComponent,
				props: page.props,
			}),
		});
		const Page = page(({ boundary }) => `<main>${boundary(() => 'late')}</main>`, {
			layout: eco.layout({
				integration: 'streaming',
				identity: identity('layout'),
				dependencies: { components: [foreignChild] },
				render: (({ children, boundary }: TestBoundaryProps & { children: string }) =>
					`${foreignChild({ label: 'shell' })}${children}${boundary(() => foreignChild({ label: 'late' }))}`) as never,
			} as Parameters<typeof eco.layout>[0]),
		});

		const response = await stream(Page, { app });

		expect(await response.next()).toMatch(/<other-owner><b>shell<\/b><\/other-owner><main>.*Loading/);
		const late = await response.rest();
		expect(late).toMatch(/data-for="b-eco-[\w-]+-0">late<\/template>/);
		expect(late).toMatch(/data-for="b-eco-[\w-]+-1"><other-owner><b>late<\/b><\/other-owner><\/template>/);
	});

	/**
	 * @remarks
	 * Only a document part streams, and core gives none an instance id, so no route can stamp a streamed render. The
	 * test adds the id to reach the decision on the streamed path.
	 */
	it('does not stamp a streamed shell that is a lone Foreign Subtree token as an Island Host', async () => {
		const app = createStreamingApp();
		const renderer = app.renderer();
		const renderComponent = renderer.renderComponent.bind(renderer);
		const spy = vi.spyOn(renderer, 'renderComponent').mockImplementation((input) =>
			renderComponent({
				...input,
				integrationContext: { ...input.integrationContext, componentInstanceId: 'page_n_1' },
			}),
		);
		const Page = page(() => foreignChild({ label: 'only' }), {
			dependencies: { components: [foreignChild], scripts: ['./report.script.ts'] },
		});

		await execute(Page, { app });

		const render = await spy.mock.results[0]!.value;
		expect(render).toHaveProperty('lateStream');
		expect(render.html).toBe('<other-owner><b>only</b></other-owner>');
		expect(render.rootAttributes).toBeUndefined();
	});

	it('gives every render its own id, safe in an attribute or a script', async () => {
		const Page = page(({ boundary }) => boundary(() => 'page'), {
			layout: layout('layout', ({ children, boundary }) => `${children}${boundary(() => 'layout')}`),
		});

		const html = await (await stream(Page)).rest();
		const ids = [...html.matchAll(/data-for="([^"]+)"/g)].map((match) => match[1]);

		expect(new Set(ids).size).toBe(2);
		for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
	});

	it('includes an asset that is only needed by an attribute late content may add', async () => {
		const app = createStreamingApp({
			globalAssets: [
				{ kind: 'script', srcUrl: '/late.js', position: 'head', requiredElementAttribute: 'data-late' },
			],
		});
		const Page = page(({ boundary }) => boundary(() => '<p data-late></p>'));

		expect(await (await stream(Page, { app })).rest()).toContain('<script src="/late.js"');
		const finished = await execute(
			page(() => '<p></p>'),
			{ app },
		);
		expect(finished.body).not.toContain('/late.js');
	});

	it('streams a view a full render answers, whatever its cache, and never a partial one', async () => {
		const view = page(({ boundary }) => `<main>${boundary(() => 'ready')}</main>`, { cache: undefined });
		const renderer = createStreamingApp().renderer();

		const full = await renderer.renderExplicitView(view as EcoComponent<object>, {}, { request: request() });
		const partial = await renderer.renderExplicitView(
			view as EcoComponent<object>,
			{},
			{ request: request(), partial: true },
		);

		expect((await read(full.body).next())!).toContain('Loading');
		expect(await partial.text()).toBe('<main>ready</main>');
		expect(full.headers.get('Vary')).toBe(FINISHED_HTML_HEADER);
		expect(partial.headers.has('Vary')).toBe(false);
	});

	it('leaves a view response that varies on everything as it is', async () => {
		const view = page(() => '<p></p>') as EcoComponent<object>;

		const response = await createStreamingApp()
			.renderer()
			.renderExplicitView(view, {}, { request: request(), headers: { Vary: '*' } });

		expect(response.headers.get('Vary')).toBe('*');
	});
});

describe('a Layout with children in late content', () => {
	it('holds the frames of the renders inside until the frame with the children', async () => {
		const gate = Promise.withResolvers<void>();
		const Layout = layout('layout', ({ children, boundary }) =>
			boundary(async () => {
				await gate.promise;
				return `<section>${children}</section>`;
			}),
		);
		const Wrapped = page(({ boundary }) => `<p>${boundary(() => 'page content')}</p>`, { layout: Layout });

		const response = await stream(Wrapped);
		await response.next();
		const rest = response.rest();
		gate.resolve();
		const html = await rest;

		expect(html).not.toContain('eco-layout-children');
		expect(html.indexOf('<section><p>')).toBeGreaterThan(-1);
		expect(html.indexOf('>page content<')).toBeGreaterThan(html.indexOf('<section><p>'));
	});

	it('sends nothing of the Page when the Layout leaves it out, and reports the Layout', async () => {
		const { warn } = spyOnLogger();
		const Layout = layout('gate', ({ boundary }) => boundary(() => 'sign in'));
		const Wrapped = page(({ boundary }) => `<p>${boundary(() => 'secret')}</p>`, { layout: Layout });

		const html = await (await stream(Wrapped)).rest();

		expect(html).toContain('sign in');
		expect(html).not.toContain('secret');
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('did not render its children'));
	});

	it('sends nothing of the Page when a finished Layout around it leaves it out', async () => {
		spyOnLogger();
		const Gate = layout('gate', () => 'sign in', 'finished-only');
		const Wrapped = page(({ boundary }) => boundary(() => 'secret'), { layout: Gate });

		const result = await execute(Wrapped);

		const html = await new Response(result.body as BodyInit).text();
		expect(html).toContain('sign in');
		expect(html).not.toContain('secret');
	});

	it('does not hold anything back when the Layout shell has the children', async () => {
		const gate = Promise.withResolvers<string>();
		const Layout = layout('layout', ({ children, boundary }) => `${children}${boundary(() => gate.promise)}`);
		const Wrapped = page(({ boundary }) => boundary(() => 'page content'), { layout: Layout });

		const response = await stream(Wrapped);
		await response.next();

		expect(await response.next()).toContain('page content');
		gate.resolve('aside');
		expect(await response.rest()).toContain('aside');
	});
});

describe('a streamed Page that fails', () => {
	it('keeps the status of a throw before the shell is ready and aborts what already runs', async () => {
		let signal: AbortSignal | undefined;
		const Page = page(({ signal: value }) => ((signal = value), 'page'), {
			layout: layout('layout', () => {
				throw HttpError.NotFound('no report');
			}),
		});

		await expect(execute(Page)).rejects.toMatchObject({ status: 404 });
		expect(signal?.aborted).toBe(true);
	});

	it('still sends a later boundary and closes the document after one rejects', async () => {
		const { error } = spyOnLogger();
		const later = Promise.withResolvers<string>();
		const Page = page(
			({ boundary }) =>
				`${boundary(() => Promise.reject(new Error('database down')))}${boundary(() => later.promise)}`,
		);

		const response = await stream(Page);
		await response.next();
		const rest = response.rest();
		later.resolve('later');

		expect(await rest).toMatch(/>later<.*<\/body><\/html>$/s);
		expect(error).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining('report.tsx'),
			expect.stringContaining('database down'),
		);
	});

	it('loses only the boundary whose Foreign Child fails', async () => {
		const { error } = spyOnLogger();
		const failing = eco.component({
			integration: 'other',
			identity: identity('failing', 'other'),
			render: () => {
				throw new Error('widget failed');
			},
		}) as unknown as () => string;
		const Page = page(({ boundary }) => `${boundary(() => `lost ${failing()}`)}${boundary(() => 'later')}`, {
			dependencies: { components: [failing] },
		});

		const html = await (await stream(Page)).rest();

		expect(html).toMatch(/>later<.*<\/body><\/html>$/s);
		expect(html).not.toContain('lost');
		expect(error).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining('report.tsx'),
			expect.stringContaining('widget failed'),
		);
	});

	it('closes the document at the time limit with one warning that names the Page', async () => {
		vi.useFakeTimers();
		const { error, warn } = spyOnLogger();
		const response = await stream(page(({ boundary }) => boundary(NEVER)));
		const rest = response.rest();

		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS + CLOSING_FRAMES_MS);

		expect(await rest).toMatch(/<\/body><\/html>$/);
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('report.tsx'));
		expect(error).not.toHaveBeenCalled();
	});

	it('aborts the signal and logs nothing when the client leaves', async () => {
		const { error, warn } = spyOnLogger();
		let signal: AbortSignal | undefined;
		const response = await stream(page(({ boundary }) => boundary((value) => ((signal = value), NEVER()))));
		await response.next();
		const pending = response.next();
		await vi.waitFor(() => expect(signal).toBeDefined());

		await response.cancel();
		await pending;
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(signal?.reason).toBeInstanceOf(ClientDisconnectedError);
		expect(warn).not.toHaveBeenCalled();
		expect(error).not.toHaveBeenCalled();
	});
});

describe('an Html template with the Page in late content', () => {
	const template = (render: Render) => render as unknown as EcoComponent<HtmlTemplateProps>;

	it('holds the frames of the Page until the frame with its markup', async () => {
		const gate = Promise.withResolvers<void>();
		const app = createStreamingApp({
			htmlTemplate: template(
				({ children, boundary }) =>
					`<html><head></head><body>${boundary(async () => {
						await gate.promise;
						return `<main>${children}</main>`;
					})}</body></html>`,
			),
		});

		const response = await stream(
			page(({ boundary }) => `<p>${boundary(() => 'page content')}</p>`),
			{ app },
		);
		const rest = response.rest();
		await new Promise((resolve) => setTimeout(resolve, 0));
		gate.resolve();
		const html = await rest;

		expect(html).not.toContain('eco-layout-children');
		expect(html.indexOf('<main><p>')).toBeGreaterThan(-1);
		expect(html.indexOf('>page content<')).toBeGreaterThan(html.indexOf('<main><p>'));
	});
});

describe('finished HTML', () => {
	const failing = ({ boundary }: TestBoundaryProps) =>
		`<main>${boundary(() => Promise.reject(new Error('database down')), { fallback: 'Unavailable' })}</main>`;

	const document = (body: string) =>
		`<!DOCTYPE html><html><head><title>Test</title></head><body>${body}</body></html>`;

	it('leaves a Page without "stream" byte for byte as it was', async () => {
		const Page = page(({ boundary }) => `<main>${boundary(() => 'ready')}</main>`, {
			stream: undefined,
			layout: layout('layout', ({ children }) => `<nav></nav>${children}`),
		});

		expect((await execute(Page)).body).toBe(document('<nav></nav><main>ready</main>'));
	});

	it('is returned by an Integration without the streaming hook', async () => {
		const Page = page(({ boundary }) => `<main>${boundary(() => 'ready')}</main>`, {
			integration: 'finished-only',
			identity: identity('page', 'finished-only'),
		});
		const result = await createStreamingApp()
			.renderer('finished-only')
			.execute({ file: FILE, pageModule: { default: Page } as unknown as EcoPageFile, request: request() });

		expect(result.body).toBe(document('<main>ready</main>'));
	});

	it('is returned to a request that asks for it, with the fallback of a failed boundary', async () => {
		const { error } = spyOnLogger();

		const result = await execute(page(failing), { request: request({ [FINISHED_HTML_HEADER]: '1' }) });

		const [, id] = /<!--(b-eco-[\w-]+)-->/.exec(result.body as string)!;
		expect(result.body).toBe(document(`<main><!--${id}-->Unavailable<!--/${id}--></main>`));
		expect(error).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining('report.tsx'),
			expect.stringContaining('database down'),
		);
	});

	it('is returned at the time limit with the fallback and one warning', async () => {
		vi.useFakeTimers();
		const { error, warn } = spyOnLogger();
		const rendered = execute(
			page(({ boundary }) => boundary(NEVER)),
			{ request: request({ [FINISHED_HTML_HEADER]: '1' }) },
		);

		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);

		expect((await rendered).body).toContain('Loading');
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('report.tsx'));
		expect(error).not.toHaveBeenCalled();
	});

	it('is returned to a HEAD request, whose body nobody reads', async () => {
		const result = await execute(
			page(({ boundary }) => boundary(() => 'ready')),
			{ request: new Request('http://localhost/report', { method: 'HEAD' }) },
		);

		expect(result.body).toBeTypeOf('string');
	});

	it('is returned while the development server runs', async () => {
		const app = createStreamingApp();
		requireBuildRuntime(app.appConfig).hmr = createEnabledHmrManager();

		const result = await execute(
			page(({ boundary }) => boundary(() => 'ready')),
			{ app },
		);

		expect(result.body).toContain('ready');
		expect(result.body).toBeTypeOf('string');
	});

	it.each([
		['a build', true, 'dynamic'],
		['a cacheable render', false, 'static'],
	])('fails %s when a boundary fails for good, naming the Page', async (_name, building, cache) => {
		spyOnLogger();
		const app = createStreamingApp();
		requireAppRuntime(app.appConfig).staticGenerationActive = building;
		const Page = page(failing, { stream: undefined, cache });

		await expect(execute(Page, { app, request: undefined })).rejects.toThrow(/report\.tsx.*database down/);
	});

	it('serves the fallback of a failed boundary in a view, whose response is never cached', async () => {
		const { error } = spyOnLogger();
		const view = page(failing, { stream: undefined, cache: 'static' }) as EcoComponent<object>;

		const response = await createStreamingApp().renderer().renderExplicitView(view, {}, { request: request() });

		expect(await response.text()).toContain('Unavailable');
		expect(error).toHaveBeenCalledOnce();
	});

	it('aborts what a partial view started when the view throws', async () => {
		let started: AbortSignal | undefined;
		const view = page(({ signal }) => {
			started = signal;
			throw new Error('partial failed');
		}) as EcoComponent<object>;

		await expect(createStreamingApp().renderer().renderExplicitView(view, {}, { partial: true })).rejects.toThrow(
			'partial failed',
		);
		expect(started?.aborted).toBe(true);
	});

	it('starts no time limit for a signal read after the render finished', async () => {
		vi.useFakeTimers();
		const { warn } = spyOnLogger();
		const delivery = new RouteDelivery({
			pageName: 'page',
			documentId: 'test',
			streams: false,
			rejectsFailedBoundaries: false,
		});
		const { signal } = (delivery.finish(), delivery.createRenderDelivery());

		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);

		expect(signal.aborted).toBe(false);
		expect(warn).not.toHaveBeenCalled();
	});

	it.each([
		{ cache: 'static' as const, fails: true },
		{ cache: { revalidate: 60 }, fails: true },
		{ cache: 'dynamic' as const, fails: false },
	])(
		'fails a view sent with its own strategy $cache when a part failed for good: $fails',
		async ({ cache, fails }) => {
			spyOnLogger();
			const view = page(({ boundary }) => boundary(() => Promise.reject(new Error('database down'))), {
				stream: undefined,
				cache,
			}) as EcoComponent<object>;
			const response = createStreamingApp()
				.renderer()
				.renderExplicitView(view, {}, { request: request(), usesCacheStrategy: true });

			if (fails) await expect(response).rejects.toThrow('database down');
			else expect(await (await response).text()).toContain('Loading');
		},
	);

	it.each([false, true])('takes an error the render logged itself (cached: %s)', (cached) => {
		const { error } = spyOnLogger();
		const delivery = new RouteDelivery({
			pageName: 'page',
			documentId: 'test',
			streams: !cached,
			rejectsFailedBoundaries: cached,
		});
		const failure = new Error('no such order');
		delivery.createRenderDelivery().onError(failure, { retriesInBrowser: false, isLogged: true });
		const check = () => delivery.assertNoFailedBoundaries();

		if (cached) expect(check).toThrow('no such order');
		else expect(check).not.toThrow();
		expect(error).not.toHaveBeenCalled();
		delivery.finish();
	});

	it('does not fail a build for a boundary the browser retries', async () => {
		spyOnLogger();
		const app = createStreamingApp();
		requireAppRuntime(app.appConfig).staticGenerationActive = true;
		const Page = page(
			({ boundary }) => boundary(() => Promise.reject(new Error('client only')), { retriesInBrowser: true }),
			{ stream: undefined, cache: 'static' },
		);

		await expect(execute(Page, { app, request: undefined })).resolves.toMatchObject({
			body: expect.stringContaining('Loading'),
		});
	});
});

describe('a client that leaves', () => {
	const REASON = new ClientDisconnectedError();
	const viewRequest = (signal: AbortSignal) => new Request('http://localhost/report', { signal });

	/** Holds the boundary of a render until the client leaves, and records how the render's own signal ended. */
	function pendingBoundary() {
		const waiting = Promise.withResolvers<AbortSignal>();
		const render: Render = ({ boundary }) =>
			`<main>${boundary((signal) => (waiting.resolve(signal), NEVER()))}</main>`;
		return { render, waiting: waiting.promise };
	}

	it('fails a finished render with the reason, and logs nothing', async () => {
		const { error, warn } = spyOnLogger();
		const client = new AbortController();
		const { render, waiting } = pendingBoundary();
		const rendered = execute(page(render, { stream: undefined }), { signal: client.signal });
		rendered.catch(() => {});
		const signal = await waiting;

		client.abort(REASON);

		await expect(rendered).rejects.toBe(REASON);
		expect(signal.reason).toBe(REASON);
		expect(warn).not.toHaveBeenCalled();
		expect(error).not.toHaveBeenCalled();
	});

	it.each([true, false])('fails a view, partial: %s', async (partial) => {
		const client = new AbortController();
		const { render, waiting } = pendingBoundary();
		const view = page(render, { cache: 'static', stream: undefined }) as EcoComponent<object>;
		const rendered = createStreamingApp()
			.renderer()
			.renderExplicitView(view, {}, { request: viewRequest(client.signal), partial });
		rendered.catch(() => {});
		await waiting;

		client.abort(REASON);

		await expect(rendered).rejects.toBe(REASON);
	});

	it('does not report a finished Layout whose children were in the content it lost', async () => {
		const { error, warn } = spyOnLogger();
		const client = new AbortController();
		const waiting = Promise.withResolvers<void>();
		const Layout = layout('layout', ({ boundary }) => boundary(() => (waiting.resolve(), NEVER())));
		const rendered = execute(
			page(() => 'page', { stream: undefined, layout: Layout }),
			{ signal: client.signal },
		);
		rendered.catch(() => {});
		await waiting.promise;

		client.abort(REASON);

		await expect(rendered).rejects.toBe(REASON);
		expect(warn).not.toHaveBeenCalled();
		expect(error).not.toHaveBeenCalled();
	});

	it('still returns a render that waited for nothing', async () => {
		const view = await createStreamingApp()
			.renderer('other')
			.renderExplicitView(
				foreignChild as unknown as EcoComponent<object>,
				{ label: 'done' },
				{
					request: viewRequest(AbortSignal.abort(REASON)),
					partial: true,
				},
			);

		expect(await view.text()).toContain('done');
	});

	it.each(['static', { revalidate: 60 }])('never aborts a render that is cached with %j', async (cache) => {
		const client = new AbortController();
		const content = Promise.withResolvers<string>();
		const waiting = Promise.withResolvers<AbortSignal>();
		const Page = page(({ boundary }) => boundary((signal) => (waiting.resolve(signal), content.promise)), {
			stream: undefined,
			cache,
		});
		const rendered = execute(Page, { request: undefined, signal: client.signal });
		const signal = await waiting.promise;

		client.abort(REASON);
		content.resolve('ready');

		expect((await rendered).body).toContain('ready');
		expect(signal.aborted).toBe(false);
	});
});

describe('a CSP nonce', () => {
	const Page = () => page(({ boundary }) => `<main>${boundary(() => 'ready')}</main>`);
	const inlineAsset = { kind: 'script', inline: true, content: 'boot()' } as const;

	const scriptNonces = (html: string) =>
		Array.from(html.matchAll(/<script([^>]*)>/g), ([, attributes]) => attributes.match(/ nonce="([^"]*)"/)?.[1]);

	const render = async (nonce: string | undefined, headers?: Record<string, string>) => {
		const contexts: (string | undefined)[] = [];
		const app = createStreamingApp({
			globalAssets: [inlineAsset],
			documentContributions: (context) => {
				contexts.push(context.renderOptions?.nonce);
				return undefined;
			},
		});
		const { body } = await app.renderer().execute({
			file: FILE,
			pageModule: { default: Page() } as unknown as EcoPageFile,
			request: request(headers),
			nonce,
		});
		return { html: await new Response(body as BodyInit).text(), contexts };
	};

	it.each([
		['streamed', undefined],
		['finished', { [FINISHED_HTML_HEADER]: '1' }],
	])('goes on every inline script of a %s render and to the document contributions', async (kind, headers) => {
		const { html, contexts } = await render('abc123', headers);

		expect(scriptNonces(html)).toEqual(Array(kind === 'streamed' ? 2 : 1).fill('abc123'));
		expect(contexts).toEqual(['abc123']);
	});

	it('reaches the finished renders of a Page', async () => {
		const Finished = page(({ nonce }) => `<b>${nonce}</b>`, { stream: undefined, integration: 'finished-only' });
		const { body } = await createStreamingApp()
			.renderer('finished-only')
			.execute({
				file: FILE,
				pageModule: { default: Finished } as unknown as EcoPageFile,
				request: request(),
				nonce: 'abc123',
			});

		expect(body).toContain('<b>abc123</b>');
	});

	it('is the one of each request', async () => {
		expect((await render('first0')).html).toContain('<script nonce="first0">$reveal');
		expect((await render('second')).html).toContain('<script nonce="second">$reveal');
	});

	it.each(['static', { revalidate: 60 }])('fails a Page with cache %j, naming its file', async (cache) => {
		const Static = page(() => 'ready', { stream: undefined, cache });

		await expect(execute(Static, { nonce: 'abc123' })).rejects.toThrow(
			/pages\/report\.tsx was given a CSP nonce.*is stored and would repeat/,
		);
	});

	it.each(['', 'a b', 'a"><script>', "a' 'unsafe-inline", 'abc===', 'a=b'])(
		'rejects %j in a Page render and in a partial view',
		async (nonce) => {
			await expect(execute(Page(), { nonce })).rejects.toThrow('invalid CSP nonce');
			await expect(
				createStreamingApp()
					.renderer()
					.renderExplicitView(Page() as EcoComponent<object>, {}, { partial: true, nonce }),
			).rejects.toThrow('invalid CSP nonce');
		},
	);

	it.each(['abc123', 'a+/b==', 'a-_b='])('accepts %j', async (nonce) => {
		await expect(execute(Page(), { nonce })).resolves.toMatchObject({ streamed: true });
	});

	it('fails while static generation runs, for a view too', async () => {
		const app = createStreamingApp();
		requireAppRuntime(app.appConfig).staticGenerationActive = true;
		const view = Page() as EcoComponent<object>;

		await expect(app.renderer().renderExplicitView(view, {}, { nonce: 'abc123' })).rejects.toThrow('would repeat');
	});

	it.each([
		['full', false],
		['partial', true],
	])('reaches a %s view and its assets, whatever its cache', async (_kind, partial) => {
		const view = page(({ nonce }) => `<b>${nonce}</b>`, { cache: 'static', stream: undefined });
		const renderer = createStreamingApp({ globalAssets: [inlineAsset] }).renderer();

		const response = await renderer.renderExplicitView(
			view as EcoComponent<object>,
			{},
			{ request: request(), partial, nonce: 'abc123' },
		);
		const html = await response.text();

		expect(html).toContain('<b>abc123</b>');
		expect(scriptNonces(html)).toEqual(['abc123']);
		if (partial) expect(html).toMatch(/^<template data-eco-assets=/);
	});
});

describe('a streamed Page over the Node server', () => {
	async function serve(Page: EcoComponent) {
		const server = createServer(async (_request, response) => {
			const { body } = await execute(Page);
			await new NodeHttpRequestBridge()
				.sendNodeResponse(response, new Response(body as BodyInit))
				.catch(() => {});
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		return {
			url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
			[Symbol.asyncDispose]: async () => {
				server.closeAllConnections();
				await new Promise((resolve) => server.close(resolve));
			},
		};
	}

	it('reaches the client in parts, the fallback before its content', async () => {
		const content = Promise.withResolvers<string>();
		await using server = await serve(page(({ boundary }) => boundary(() => content.promise)));

		const { next, rest } = read((await fetch(server.url)).body);
		expect(await next()).toContain('Loading');
		content.resolve('ready');
		expect(await rest()).toMatch(/ready.*<\/body><\/html>$/s);
	});

	it('aborts the render when the client closes the connection', async () => {
		const { error, warn } = spyOnLogger();
		const reason = Promise.withResolvers<unknown>();
		await using server = await serve(
			page(({ boundary, signal }) => {
				signal?.addEventListener('abort', () => reason.resolve(signal.reason));
				return boundary(NEVER);
			}),
		);

		const client = new AbortController();
		const { next } = read((await fetch(server.url, { signal: client.signal })).body);
		await next();
		client.abort();

		expect(await reason.promise).toBeInstanceOf(ClientDisconnectedError);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(warn).not.toHaveBeenCalled();
		expect(error).not.toHaveBeenCalled();
	});
});

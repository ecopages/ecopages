import { getEventListeners } from 'node:events';
import { setImmediate as nextTask } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eco, type EcoComponent, type EcoPageFile, type HtmlTemplateProps } from '@ecopages/core';
import type { ComponentRenderInput, ComponentRenderResult, RenderDelivery } from '@ecopages/core/integration';
import { createTestAppConfig, createTestIntegration } from '@ecopages/testing';
import { AutoSuspense, SuspenseRoot } from '@kitajs/html/suspense';
import { setResolvedLazyTriggers } from '../../../../core/src/eco/component-internal-state.ts';
import { ClientDisconnectedError } from '../../../../core/src/errors/client-disconnected-error.ts';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import {
	CLOSING_FRAMES_MS,
	RENDER_TIME_LIMIT_MS,
	RenderTimeLimitError,
} from '../../../../core/src/route-renderer/orchestration/streaming/render-lifetime.ts';
import { KitaSuspenseScope } from '../suspense-scope.ts';
import { KitaRenderer, kitaRendererHooks } from '../kitajs-renderer.ts';

const { rootDir } = await createTestAppConfig();
const identity = (id: string, integration = 'kitajs') => ({
	id,
	file: `${rootDir}/src/${id}.tsx`,
	integration,
});

const htmlTemplate = (({ children }: HtmlTemplateProps) =>
	`<html><body>${children}</body></html>`) as unknown as EcoComponent<HtmlTemplateProps>;
htmlTemplate.config = { integration: 'kitajs', identity: identity('html') };

/** Replaces the Html template for one test. */
let shell: EcoComponent<HtmlTemplateProps> | undefined;

class SuspenseTestKitaRenderer extends KitaRenderer {
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return shell ?? htmlTemplate;
	}

	protected override async resolveDependencies(): Promise<[]> {
		return [];
	}
}

/** The children each component of the other Integration received. */
const received: unknown[] = [];

/** Takes array children and escapes their strings, as Ecopages JSX does, and records what it was given. */
class OtherRenderer extends KitaRenderer {
	override name = 'other';

	override async renderComponent(input: ComponentRenderInput): Promise<ComponentRenderResult> {
		const children = input.children ?? input.props.children;
		if (!Array.isArray(children)) return super.renderComponent(input);
		received.push(children);
		const text = children
			.flat(Infinity)
			.filter((child) => typeof child === 'string')
			.join('');
		return super.renderComponent({ ...input, children: text.replaceAll('<', '&lt;') });
	}
}

async function createRenderer() {
	const appConfig = await createTestAppConfig({
		integrations: [
			createTestIntegration({ name: 'kitajs', extensions: ['.kita.tsx'], renderer: SuspenseTestKitaRenderer }),
			createTestIntegration({ name: 'other', extensions: ['.other.tsx'], renderer: OtherRenderer }),
		],
	});
	return new SuspenseTestKitaRenderer({
		appConfig,
		assetResolver: { processDependencies: async () => [] } as never,
		resolvedIntegrationDependencies: [],
	});
}

type Options = Record<string, unknown>;

const page = (render: () => string | Promise<string>, options: Options = {}) =>
	eco.page({
		integration: 'kitajs',
		identity: identity('page'),
		cache: 'dynamic',
		stream: true,
		render: render as () => string,
		...options,
	} as Parameters<typeof eco.page>[0]) as unknown as EcoComponent;

const layout = (render: (props: { children: string }) => string) =>
	eco.layout({
		integration: 'kitajs',
		identity: identity('layout'),
		render: render as unknown as () => string,
	} as Parameters<typeof eco.layout>[0]) as unknown as EcoComponent;

/** A component of another Integration, which wraps the children it receives. */
const card = eco.component({
	integration: 'other',
	identity: identity('card', 'other'),
	render: ({ children }: { children?: string }) => `<article>${children ?? 'card'}</article>`,
}) as unknown as (props: { children?: string }) => string;

const failingCard = eco.component({
	integration: 'other',
	identity: identity('failing-card', 'other'),
	render: () => {
		throw new Error('card failed');
	},
}) as unknown as (props: { children?: string }) => string;

const suspense = (fallback: string, content: Promise<string> | string, catchContent?: string) =>
	AutoSuspense({
		fallback: fallback as 'safe',
		children: content as 'safe',
		catch: catchContent as 'safe' | undefined,
	}) as string;

const gate = () => Promise.withResolvers<string>();

/** `request: null` renders as a build does, with no request. */
async function execute(Page: EcoComponent, request: Request | null = new Request('http://localhost/page')) {
	const renderer = await createRenderer();
	return await renderer.execute({
		file: identity('page').file,
		pageModule: { default: Page } as unknown as EcoPageFile,
		request: request ?? undefined,
	});
}

async function stream(Page: EcoComponent) {
	const { body } = await execute(Page);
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

/** A declared Component with a resolved lazy trigger, which core stamps on the first element of its output. */
function lazyComponent(triggerId: string, render: () => string): () => string {
	const component = eco.component({
		integration: 'kitajs',
		identity: identity(triggerId),
		render: render as never,
	} as Parameters<typeof eco.component>[0]) as unknown as EcoComponent;
	setResolvedLazyTriggers(component.config!, [{ triggerId, rules: [] }] as never);
	return component as unknown as () => string;
}

const ready = (html: string) => Promise.resolve(html);

const spyOnLogger = () => ({
	error: vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger),
	warn: vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger),
});

afterEach(() => {
	vi.useRealTimers();
	shell = undefined;
	received.length = 0;
	expect(SuspenseRoot.requests.size).toBe(0);
});

describe('a streamed Kita Page', () => {
	it('sends the fallback first, then the content with the script that puts it in place', async () => {
		const content = gate();
		const response = await stream(page(() => `<main>${suspense('Loading', content.promise)}</main>`));

		const shell = await response.next();

		expect(shell).toMatch(/<main><div id="B:kita-eco-[\w-]+:1" data-sf>Loading<\/div><\/main>/);
		expect(shell).not.toContain('</body>');
		content.resolve('<p>Ready</p>');
		expect(await response.rest()).toMatch(
			/^<script>[^<]*[\s\S]*function \$KITA_RC[\s\S]*<\/script><template id="N:(kita-[\w-]+:1)" data-sr><p>Ready<\/p><\/template><script id="S:\1" data-ss>\$KITA_RC\("\1"\)<\/script><\/body><\/html>$/,
		);
	});

	it('keeps the fallback of a rejected boundary and still sends a slower one', async () => {
		const logger = spyOnLogger();
		const failing = gate();
		const slow = gate();
		const response = await stream(
			page(() => `${suspense('Failing', failing.promise)}${suspense('Slow', slow.promise)}`),
		);
		await response.next();

		failing.reject(new Error('boom'));
		await vi.waitFor(() => expect(logger.error).toHaveBeenCalledOnce());
		slow.resolve('<p>Slow content</p>');
		const html = await response.rest();

		expect(html).toContain('<p>Slow content</p>');
		expect(html).toMatch(/<\/body><\/html>$/);
		expect(html.match(/<template/g)).toHaveLength(1);
		expect(logger.error.mock.calls[0]?.[0]).toContain('src/page.tsx');
	});

	it('sends a nested boundary that settled first after the frame with its fallback', async () => {
		const outer = gate();
		const response = await stream(
			page(() => {
				const inner = suspense('Inner', Promise.resolve('<i>inner content</i>'));
				return suspense(
					'Outer',
					outer.promise.then((html) => `${html}${inner}`),
				);
			}),
		);
		const shell = await response.next();

		outer.resolve('<b>outer content</b>');
		const html = await response.rest();

		expect(shell).not.toContain('Inner');
		expect(html.indexOf('<b>outer content</b>')).toBeGreaterThan(-1);
		expect(html.indexOf('<i>inner content</i>')).toBeGreaterThan(html.indexOf('<b>outer content</b>'));
	});

	it('keeps the boundaries of concurrent requests apart', async () => {
		const first = [gate(), gate()];
		const second = [gate(), gate()];
		const render = (gates: typeof first) => page(() => gates.map((g) => suspense('Wait', g.promise)).join(''));
		const [a, b] = await Promise.all([stream(render(first)), stream(render(second))]);
		const [shellA, shellB] = await Promise.all([a.next(), b.next()]);

		second[1]!.resolve('beta-two');
		first[0]!.resolve('alpha-one');
		second[0]!.resolve('beta-one');
		first[1]!.resolve('alpha-two');
		const [htmlA, htmlB] = await Promise.all([a.rest(), b.rest()]);

		const content = (shell: string, html: string) =>
			[...shell.matchAll(/id="B:([^"]+)"/g)].map(
				([, key]) => new RegExp(`id="N:${key}" data-sr>([^<]*)<`).exec(html)?.[1],
			);
		expect(content(shellA!, htmlA)).toEqual(['alpha-one', 'alpha-two']);
		expect(content(shellB!, htmlB)).toEqual(['beta-one', 'beta-two']);
		expect(htmlA).not.toContain('beta-');
		expect(htmlB).not.toContain('alpha-');
	});

	it('streams the boundaries of a Layout and of the Page', async () => {
		const inLayout = gate();
		const inPage = gate();
		const Page = page(() => `<main>${suspense('Page', inPage.promise)}</main>`, {
			layout: layout(({ children }) => `<nav>${suspense('Menu', inLayout.promise)}</nav>${children}`),
		});

		const response = await stream(Page);
		const shell = await response.next();
		inPage.resolve('page content');
		inLayout.resolve('menu content');
		const html = await response.rest();

		const ids = [...shell!.matchAll(/id="B:([^"]+)"/g)].map((match) => match[1]);
		expect(new Set(ids).size).toBe(2);
		for (const id of ids) expect(html).toContain(`$KITA_RC("${id}")`);
		expect(html).toContain('menu content');
		expect(html).toContain('page content');
	});

	it('sends late table rows inside the table that waits for them', async () => {
		const rows = gate();
		const response = await stream(
			page(() =>
				suspense(
					'Loading rows',
					rows.promise.then((row) => `<table><tbody>${row}</tbody></table>`),
				),
			),
		);
		await response.next();

		rows.resolve('<tr><td>42</td></tr>');

		expect(await response.rest()).toContain(
			'data-sr><table><tbody><tr><td>42</td></tr></tbody></table></template>',
		);
	});

	it('renders Foreign Children in late content, and reveals a boundary passed to one', async () => {
		const late = gate();
		const wrapped = gate();
		const Page = page(
			() =>
				`${suspense(
					'Late',
					late.promise.then(() => card({})),
				)}${card({ children: suspense('Wrapped', wrapped.promise) })}`,
			{ dependencies: { components: [card] } },
		);

		const response = await stream(Page);
		const shell = await response.next();
		late.resolve('');
		wrapped.resolve('<em>wrapped content</em>');
		const html = await response.rest();

		expect(shell).toMatch(/<article><div id="B:[^"]+" data-sf>Wrapped<\/div><\/article>/);
		expect(html).toContain('<article>card</article></template>');
		expect(html).toContain('<em>wrapped content</em></template>');
	});

	it('drops a boundary whose Foreign Child fails with the boundaries in it, and still sends the next', async () => {
		const { error } = spyOnLogger();
		const [outer, inner, wrapped, last] = [gate(), gate(), gate(), gate()];
		const Page = page(
			() =>
				`${suspense(
					'Outer',
					outer.promise.then(
						() =>
							`${suspense('Inner', inner.promise)}${failingCard({ children: suspense('Wrapped', wrapped.promise) })}`,
					),
				)}${suspense('Last', last.promise)}`,
			{ dependencies: { components: [failingCard] } },
		);

		const response = await stream(Page);
		await response.next();
		const rest = response.rest();
		outer.resolve('');
		await vi.waitFor(() => expect(error).toHaveBeenCalled());
		inner.resolve('inner content');
		wrapped.resolve('wrapped content');
		await new Promise((resolve) => setTimeout(resolve, 5));
		last.resolve('last content');
		const html = await rest;

		expect(html).not.toMatch(/inner content|wrapped content/);
		expect(html).toMatch(/^<script[^>]*>[\s\S]*<template id="N:[^"]+" data-sr>last content<\/template>/);
		expect(html).toMatch(/<\/body><\/html>$/);
		expect(error).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.stringContaining('card failed'));
	});

	it('releases the request of a disconnected client once nothing is running', async () => {
		const logger = spyOnLogger();
		const content = gate();
		const response = await stream(page(() => suspense('Loading', content.promise)));
		await response.next();

		await response.cancel();
		content.resolve('late');

		await vi.waitFor(() => expect(SuspenseRoot.requests.size).toBe(0));
		expect(logger.error).not.toHaveBeenCalled();
	});

	it('releases the request of a Page the Html template leaves out', async () => {
		shell = (() => '<html><body>closed</body></html>') as unknown as EcoComponent<HtmlTemplateProps>;
		shell.config = htmlTemplate.config;
		const content = gate();
		const response = await stream(page(() => suspense('Loading', content.promise)));

		expect(await response.rest()).toContain('closed</body></html>');
		content.resolve('late');
		await vi.waitFor(() => expect(SuspenseRoot.requests.size).toBe(0));
	});

	it('handles a nested boundary that rejects after a disconnect', async () => {
		const logger = spyOnLogger();
		const outer = gate();
		const inner = gate();
		const response = await stream(
			page(() =>
				suspense(
					'Outer',
					outer.promise.then(() => suspense('Inner', inner.promise)),
				),
			),
		);
		await response.next();
		await response.cancel();

		outer.resolve('');
		await new Promise((resolve) => setImmediate(resolve));
		inner.reject(new Error('late'));

		await vi.waitFor(() => expect(SuspenseRoot.requests.size).toBe(0));
		expect(logger.error).not.toHaveBeenCalled();
	});

	it('releases the request at the time limit and ends the document', async () => {
		vi.useFakeTimers();
		const logger = spyOnLogger();
		const content = gate();
		const response = await stream(page(() => suspense('Loading', content.promise)));
		await response.next();

		const rest = response.rest();
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS + 1_000);

		expect(await rest).toBe('</body></html>');
		expect(logger.warn).toHaveBeenCalledOnce();
		content.resolve('late');
		await vi.advanceTimersByTimeAsync(0);
	});

	it('releases the request of a Page that throws after creating a boundary', async () => {
		const content = gate();
		const Page = page(() => {
			suspense('Loading', content.promise);
			throw new Error('broken');
		});

		await expect(execute(Page)).rejects.toThrow('broken');
		content.resolve('late');
		await vi.waitFor(() => expect(SuspenseRoot.requests.size).toBe(0));
	});

	it("puts the nonce on Kita's helper and reveal scripts", async () => {
		const delivery: RenderDelivery = {
			renderId: 'eco-1',
			streams: true,
			nonce: 'n0nce',
			signal: new AbortController().signal,
			onError: vi.fn(),
		};
		const render = await kitaRendererHooks.streamComponent!(
			{ component: (() => suspense('Loading', Promise.resolve('ready'))) as never, props: {} },
			delivery,
		);

		let frames = '';
		for await (const { before, html, after } of render.frames) frames += `${before}${html}${after}`;

		expect(frames.match(/<script/g)).toHaveLength(2);
		expect(frames.match(/<script nonce="n0nce"/g)).toHaveLength(2);
	});
});

describe('Kita content outside every boundary that is not ready at the end of a streamed render', () => {
	const unhandled = vi.fn();

	beforeEach(() => {
		process.on('unhandledRejection', unhandled);
	});

	afterEach(() => {
		process.off('unhandledRejection', unhandled);
		unhandled.mockReset();
	});

	/** Waits past the point where Node reports a rejection nobody handled. */
	const settle = async () => {
		vi.useRealTimers();
		await new Promise((resolve) => setTimeout(resolve, 5));
	};

	/** A component of another Integration that waits for `content`. */
	const waitingCard = (content: Promise<string>) =>
		eco.component({
			integration: 'other',
			identity: identity('waiting-card', 'other'),
			render: (() => content) as never,
		}) as unknown as (props: object) => string;

	it('fails the shell of its Page at the time limit', async () => {
		vi.useFakeTimers();
		spyOnLogger();
		const content = gate();
		const rendering = execute(page(() => content.promise));
		const failure = expect(rendering).rejects.toMatchObject({ cause: expect.any(RenderTimeLimitError) });

		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);
		await failure;

		expect(SuspenseRoot.requests.size).toBe(1);
		content.resolve('late');
		await settle();
		expect(SuspenseRoot.requests.size).toBe(0);
	});

	it('fails the shell of the Page it is a Foreign Child of', async () => {
		vi.useFakeTimers();
		spyOnLogger();
		const content = gate();
		const card = waitingCard(content.promise);
		const rendering = execute(page(() => card({}), { dependencies: { components: [card] } }));
		const failure = expect(rendering).rejects.toMatchObject({ cause: expect.any(RenderTimeLimitError) });

		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);
		await failure;

		content.resolve('late');
		await settle();
		expect(SuspenseRoot.requests.size).toBe(0);
	});

	it('fails a finished Page at the time limit while content outside every boundary waits', async () => {
		vi.useFakeTimers();
		spyOnLogger();
		const content = gate();
		const rendering = execute(
			page(() => content.promise),
			null,
		);
		const failure = expect(rendering).rejects.toMatchObject({ cause: expect.any(RenderTimeLimitError) });

		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);
		await failure;

		content.resolve('late');
		await settle();
		expect(SuspenseRoot.requests.size).toBe(0);
	});

	it('loses only its boundary as a Foreign Child in late content', async () => {
		vi.useFakeTimers();
		spyOnLogger();
		const content = gate();
		const card = waitingCard(content.promise);
		const response = await stream(
			page(
				() =>
					`${suspense(
						'Loading',
						ready('').then(() => card({})),
					)}${suspense('Loading', ready('next'))}`,
				{ dependencies: { components: [card] } },
			),
		);
		const rest = response.rest();

		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS + CLOSING_FRAMES_MS - 100);

		expect(await rest).toMatch(/data-sr>next<\/template>.*<\/body><\/html>$/s);
		content.resolve('late');
		await settle();
		expect(SuspenseRoot.requests.size).toBe(0);
	});

	/** Renders the shell of `content` with a signal the test aborts. */
	const renderShell = (content: () => string | Promise<string>) => {
		const controller = new AbortController();
		const { signal } = controller;
		const onError = vi.fn();
		const delivery: RenderDelivery = { renderId: 'eco-1', streams: true, signal, onError };
		const rendering = kitaRendererHooks.streamComponent!({ component: content as never, props: {} }, delivery);
		return { controller, rendering, onError };
	};

	it('stops waiting when the render is aborted by a disconnect, and leaves no listener', async () => {
		const content = gate();
		const { controller, rendering } = renderShell(() => content.promise);
		const reason = new ClientDisconnectedError();
		await nextTask();
		expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1);
		controller.abort(reason);

		await expect(rendering).rejects.toBe(reason);

		expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
		content.resolve('late');
		await settle();
		expect(SuspenseRoot.requests.size).toBe(0);
	});

	it('stops a finished render that waits outside every boundary when the client leaves', async () => {
		const content = gate();
		const client = new AbortController();
		const reason = new ClientDisconnectedError();
		const delivery: RenderDelivery = {
			renderId: 'eco-1',
			streams: false,
			signal: new AbortController().signal,
			clientSignal: client.signal,
			onError: vi.fn(),
		};
		const rendering = new KitaSuspenseScope(delivery).render(() => content.promise);
		client.abort(reason);

		await expect(rendering).rejects.toBe(reason);

		content.resolve('late');
		await settle();
		expect(SuspenseRoot.requests.size).toBe(0);
	});

	it.each([
		[
			'rejects',
			(): string => {
				throw new Error('content failed');
			},
		],
		[
			'creates a boundary that fails',
			() =>
				suspense(
					'Loading',
					ready('').then(() => Promise.reject(new Error('late'))),
				),
		],
	])('is not an unhandled rejection when it %s later', async (_name, after) => {
		const content = gate();
		const { controller, rendering, onError } = renderShell(async () => {
			await content.promise;
			return after();
		});
		controller.abort(new Error('limit'));
		await expect(rendering).rejects.toThrow('limit');

		content.resolve('');
		await settle();

		expect(unhandled).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		expect(SuspenseRoot.requests.size).toBe(0);
	});

	it('still renders content that needs no waiting after the time limit', async () => {
		const controller = new AbortController();
		controller.abort(new Error('limit'));
		const delivery = { renderId: 'eco-1', streams: true, signal: controller.signal, onError: vi.fn() };
		const component = async () => `<p>${await ready('at once')}</p>`;

		const { shell } = await kitaRendererHooks.streamComponent!(
			{ component: component as never, props: {} },
			delivery,
		);

		expect(shell).toBe('<p>at once</p>');
	});
});

describe('a Component with a lazy script whose root is a boundary', () => {
	const cases = [
		{
			name: 'moves the trigger to the content',
			Component: () => lazyComponent('outer', () => suspense('Loading', ready('<b>ready</b>'))),
			content: '<b data-eco-trigger="outer">ready</b>',
		},
		{
			name: 'moves the trigger through content that is another boundary',
			Component: () =>
				lazyComponent('outer', () =>
					suspense(
						'Loading',
						ready('').then(() => suspense('Nested', ready('<b>ready</b>'))),
					),
				),
			content: '<b data-eco-trigger="outer">ready</b>',
		},
		{
			name: 'leaves content that has its own trigger with it',
			Component: () => {
				const Inner = lazyComponent('inner', () => suspense('Nested', ready('<b>ready</b>')));
				return lazyComponent('outer', () => suspense('Loading', ready('').then(Inner)));
			},
			content: '<b data-eco-trigger="inner">ready</b>',
		},
	];

	it.each(cases)('$name in finished HTML', async ({ Component, content }) => {
		const Lazy = Component();

		const html = await finished(page(() => `<main>${Lazy()}</main>`, { cache: 'static', stream: false }));

		expect(html).toContain(`<main>${content}</main>`);
	});

	it.each(cases)('$name in late frames', async ({ Component, content }) => {
		const Lazy = Component();
		const response = await stream(page(() => `<main>${Lazy()}</main>`));

		const html = await response.rest();

		expect(html).toContain(`data-sr>${content}</template>`);
	});
});

describe('several children passed to a Foreign Child', () => {
	const passed = (children: unknown[]) => (card as unknown as (props: { children: unknown }) => string)({ children });
	const beside = (content: Promise<string>) =>
		passed(['<h2>Title</h2>', [suspense('Loading', content), 7], null, false]);
	const finishedOptions = { cache: 'static', stream: false, dependencies: { components: [card] } };

	it('arrive as markup, with a boundary among them revealed in a streamed Page', async () => {
		const content = gate();
		const response = await stream(page(() => beside(content.promise), { dependencies: { components: [card] } }));

		const shell = await response.next();
		content.resolve('<em>ready</em>');

		expect(shell).toContain('<article><h2>Title</h2><div id="B:');
		expect(await response.rest()).toContain('data-sr><em>ready</em></template>');
	});

	it('arrive as markup, with a boundary among them put in place in a finished Page', async () => {
		const html = await finished(page(() => beside(ready('<em>ready</em>')), finishedOptions));

		expect(html).toContain('<article><h2>Title</h2><em>ready</em>7</article>');
	});

	it('arrive as markup without a boundary', async () => {
		const Page = page(() => passed(['<h2>Title</h2>', ['<p>Text</p>', 7n, undefined]]), finishedOptions);

		expect(await finished(Page)).toContain('<article><h2>Title</h2><p>Text</p>7</article>');
	});

	it('stay an array when an item is not text to Kita', async () => {
		const children = ['<h2>Title</h2>', { $$typeof: 'element' }];

		await finished(page(() => passed(children), finishedOptions));

		expect(received).toEqual([children]);
	});
});

describe('an async component passed to a Foreign Child', () => {
	const Card = card as unknown as (props: { children?: unknown }) => JSX.Element;
	const options = { dependencies: { components: [card] } };
	const finishedOptions = { ...options, cache: 'static', stream: false };

	it('arrives as markup without a boundary around it', async () => {
		const Later = async () => <em>{await ready('ready')}</em>;
		const Page = page(
			() =>
				(
					<main>
						<Card>
							<Later />
						</Card>
						<Card>
							<h2>Title</h2>
							<Later />
						</Card>
					</main>
				) as Promise<string>,
			finishedOptions,
		);

		expect(await finished(Page)).toContain(
			'<main><article><em>ready</em></article><article><h2>Title</h2><em>ready</em></article></main>',
		);
	});

	it('puts the content of a boundary it creates in place', async () => {
		const Later = async () => suspense(await ready('Loading'), ready('<em>ready</em>'));
		const Page = page(() => (<Card>{Later()}</Card>) as Promise<string>, finishedOptions);

		expect(await finished(Page)).toContain('<article><em>ready</em></article>');
	});

	it('is waited for by the boundary around the Foreign Child', async () => {
		const content = gate();
		const response = await stream(
			page(() => suspense('Loading', (<Card>{content.promise}</Card>) as Promise<string>), options),
		);

		expect(await response.next()).toContain('Loading');
		content.resolve('<em>ready</em>');

		expect(await response.rest()).toContain('data-sr><article><em>ready</em></article></template>');
	});

	it('fails the render when it rejects', async () => {
		const Page = page(
			() => (<Card>{Promise.reject(new Error('no reviews'))}</Card>) as Promise<string>,
			finishedOptions,
		);

		await expect(finished(Page)).rejects.toThrow('no reviews');
	});
});

describe('a boundary outside a Page', () => {
	const slowShell = () => {
		shell = (({ children }: HtmlTemplateProps) =>
			`<html><body>${suspense('Loading header', ready('<header>Header</header>'))}${children}</body></html>`) as unknown as EcoComponent<HtmlTemplateProps>;
		shell.config = htmlTemplate.config;
	};

	it('streams from the Html template', async () => {
		slowShell();
		const response = await stream(page(() => '<main></main>'));

		expect(await response.next()).toContain('data-sf>Loading header</div><main></main>');
		expect(await response.rest()).toContain('data-sr><header>Header</header></template>');
	});

	it('is put in place in the Html template of a finished Page', async () => {
		slowShell();

		const html = await finished(page(() => '<main></main>', { cache: 'static', stream: false }));

		expect(html).toContain('<body><header>Header</header><main></main></body>');
	});

	it('is put in place in a partial view', async () => {
		const View = page(() => `<aside>${suspense('Loading', ready('<p>ready</p>'))}</aside>`);
		const renderer = await createRenderer();

		const response = await renderer.renderExplicitView(View as EcoComponent<object>, {}, { partial: true });

		expect(await response.text()).toBe('<aside><p>ready</p></aside>');
	});
});

describe('a finished Kita Page', () => {
	it.each([
		[
			'a custom element whose name starts like a raw text element is an element',
			'<title-bar></title-bar><div><svg><title>Loading</title></svg></div>',
		],
		['an iframe holds raw text', '<iframe></div></iframe>'],
	])('finds the end of a fallback wrapper where %s', async (_case, fallback) => {
		const Page = page(() => `<main>${suspense(fallback, ready('ready'))}</main>`, {
			cache: 'static',
			stream: false,
		});

		expect(await finished(Page)).toContain('<main>ready</main>');
	});

	it('fails when a fallback leaves its wrapper without a closing div', async () => {
		const Page = page(() => suspense('<div>', ready('ready')), { cache: 'static', stream: false });

		await expect(finished(Page)).rejects.toThrow('has no closing </div>');
	});

	it('holds the content in place, with no fallback, wrapper or script', async () => {
		const Page = page(
			() =>
				`<main>${suspense(
					'<div title="<div>">Loading</div>',
					Promise.resolve().then(
						() => `<p>Ready ${suspense('Nested', Promise.resolve('<b>nested</b>'))}</p>`,
					),
				)}</main><table><tbody>${suspense('', Promise.resolve('<tr><td>42</td></tr>'))}</tbody></table>`,
			{ cache: 'static', stream: false },
		);

		const html = await finished(Page);

		expect(html).toContain(
			'<main><p>Ready <b>nested</b></p></main><table><tbody><tr><td>42</td></tr></tbody></table>',
		);
		expect(html).not.toMatch(/Loading|data-sf|<script|<template/);
	});

	it('places content in the children passed to a Foreign Child', async () => {
		const Page = page(() => card({ children: suspense('Loading', Promise.resolve('<em>ready</em>')) }), {
			dependencies: { components: [card] },
		});

		expect(await finished(Page)).toContain('<article><em>ready</em></article>');
	});

	it('shows what catch returns for a rejected boundary', async () => {
		const Page = page(() => suspense('Loading', Promise.reject<string>(new Error('boom')), '<p>Sorry</p>'));

		expect(await finished(Page)).toContain('<body><p>Sorry</p></body>');
	});

	it('fails a build when a boundary rejects without a catch', async () => {
		const Page = page(() => suspense('Loading', Promise.reject<string>(new Error('boom'))), { cache: 'static' });

		await expect(finished(Page)).rejects.toThrow('cannot be retried in the browser: boom');
	});

	it('stops waiting at the time limit', async () => {
		vi.useFakeTimers();
		spyOnLogger();
		const content = gate();
		const Page = page(() => suspense('Loading', content.promise));

		const html = execute(Page, new Request('http://localhost/page', { method: 'HEAD' }));
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS);

		expect(await new Response((await html).body as BodyInit).text()).toContain('<body>Loading</body>');
		content.resolve('late');
		await vi.advanceTimersByTimeAsync(0);
	});
});

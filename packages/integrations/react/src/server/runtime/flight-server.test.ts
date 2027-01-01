import { eco } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { Writable } from 'node:stream';
import { path } from '@ecopages/file-system/path';
import * as react from 'react';
import { createElement, Fragment, Suspense, useState, type ComponentType, type ReactNode } from 'react';
import * as reactDomServer from 'react-dom/server';
import * as reactDomServerNode from 'react-dom/server.node';
import * as reactDomStatic from 'react-dom/static';
import { build } from 'rolldown';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { setResolvedLazyTriggers } from '../../../../../core/src/eco/component-internal-state.ts';
import { renderReactHtml, type ReactRuntimeModules } from '../../render/react-runtime.ts';
import { streamReactHtml } from '../../render/react-stream.ts';
import { runWithRenderSignal } from '../../render/render-signal.ts';
import { serverComponent } from '../index.ts';
import { createClientReference, registerClientModule } from './client-reference.ts';
import { createFlightRuntime, type FlightRenderer, type FlightRuntime } from './flight-server.ts';
import { refuseForeignComponent } from './foreign-component.ts';
import { getServerRenderSubject } from './inside-flight.ts';
import { runWithComponentRenderContext } from '../../../../../core/src/eco/component-render-context.ts';

const workDir = mkdtempSync(path.join(os.tmpdir(), 'flight-server-'));
const identity = { id: 'part', name: 'Panel', file: 'src/panel.tsx', takesChildren: true };
let flight: FlightRuntime;
/** The React of server components, which has no hook that needs the browser. */
let serverReact: typeof react;

type PartRender = (
	props: Record<string, unknown>,
	context: { children: ReactNode; signal: AbortSignal },
) => ReactNode | Promise<ReactNode>;
type PageComponent = ComponentType<Record<string, unknown>>;

const declare = (render: PartRender) => {
	const declareWithIdentity = serverComponent as (...input: unknown[]) => PageComponent;
	return declareWithIdentity({ input: z.looseObject({}), render }, identity);
};
const createPart = (render: PartRender, sendsFlight = true) =>
	flight.createPart(identity, declare(render), sendsFlight);
const plain = (render: PartRender) => createPart(render, false);
const withFlight = (render: PartRender) => createPart(render);

/** Registers `component` as the module of a client component, and returns the reference server code has of it. */
function toClient<TProps>(component: (props: TProps) => ReactNode, id: string, name: string) {
	registerClientModule(id, { [name]: component });
	return createClientReference<TProps>(id, name);
}

function renderHtml(
	component: ComponentType<Record<string, unknown>>,
	props: Record<string, unknown> = {},
): Promise<string> {
	return new Promise((resolve, reject) => {
		let html = '';
		const stream = reactDomServer.renderToPipeableStream(
			createElement('main', null, createElement(component, props)),
			{
				onAllReady: () =>
					stream.pipe(
						new Writable({
							write: (chunk, _encoding, done) => {
								html += String(chunk);
								done();
							},
							final: (done) => {
								done();
								resolve(html);
							},
						}),
					),
				onShellError: reject,
				onError: () => undefined,
			},
		);
	});
}

beforeAll(async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const entry = path.join(path.dirname(path.fromFileUrl(import.meta.url)), 'flight-renderer.ts');
	await build({
		input: 'entry',
		platform: 'node',
		resolve: { conditionNames: ['react-server', 'node', 'import', 'default'] },
		plugins: [
			{
				name: 'entry',
				resolveId: (id) => (id === 'entry' ? path.join(path.dirname(entry), 'entry.ts') : undefined),
				load: (id) =>
					id.endsWith('/entry.ts')
						? `export * from ${JSON.stringify(entry)}; export * as react from 'react';`
						: undefined,
			},
		],
		output: { dir: workDir, entryFileNames: 'renderer.mjs', format: 'esm' },
	});
	const renderer = (await import(
		/* @vite-ignore */ path.toFileUrl(path.join(workDir, 'renderer.mjs')).href
	)) as FlightRenderer & { react: typeof react };
	serverReact = renderer.react;
	flight = createFlightRuntime(renderer);
}, 30_000);

afterAll(() => rmSync(workDir, { recursive: true, force: true }));

describe('a part with a client component', () => {
	it('is HTML with its Flight output, which names the component and holds none of its code', async () => {
		const Counter = toClient(
			function Counter() {
				const [count] = useState(4);
				return createElement('button', null, count);
			},
			'counter-module',
			'Counter',
		);
		const part = createPart(async () => createElement('p', null, createElement(Counter)));
		const html = await renderHtml(part);
		expect(html).toContain('<p><button>4</button></p>');
		expect(html).toContain(String.raw`I[\"counter-module\",\"Counter\",[]]`);
		expect(html).toMatch(/<script type="application\/x-eco-flight"[^>]*data-eco-flight-last="">/);
	});

	it('holds a prop and a text as text, whatever they look like', async () => {
		const hostile = `</script><b> "quoted" '\u2028\u2029 <!-- __react_foreign_subtree__root__1__ ___`;
		const Label = toClient(
			({ label }: { label: string }) => createElement('i', { title: label }),
			'label-module',
			'Label',
		);
		const part = createPart(async () =>
			createElement('p', null, createElement(Label, { label: hostile }), hostile),
		);
		const html = await renderHtml(part);
		const scripts = [...html.matchAll(/<script type="application\/x-eco-flight"[^>]*>(.*?)<\/script>/gs)];
		const written = scripts.map(([, data]) => data!);
		expect(written.join('')).not.toMatch(/<|__/);
		const rows = written.map((data) => JSON.parse(data) as string).join('');
		const row = rows.split('\n').find((line) => line.startsWith('0:['));
		const model = JSON.parse(row!.slice(2)) as [string, string, null, { children: unknown[] }];
		const [island, text] = model[3].children as [[string, string, null, { label: string }], string];
		expect(island[3].label).toBe(hostile);
		expect(text).toBe(hostile);
	});

	it('has the output of its own render in the first piece, however long that takes', async () => {
		const part = createPart(async () => {
			await new Promise((resolve) => setTimeout(resolve, 20));
			return createElement('p', null, 'late');
		});
		const [, first] = /data-eco-flight-index="0"[^>]*>(.*?)<\/script>/s.exec(await renderHtml(part))!;
		expect(JSON.parse(first!)).toMatch(/^0:.*late/m);
	});

	it('cannot end its script element early', async () => {
		const part = createPart(async () => createElement('p', null, '</script><b>'));
		const data = /<script type="application\/x-eco-flight"[^>]*>(.*?)<\/script>/s.exec(await renderHtml(part))?.[1];
		expect(JSON.parse(data!)).toContain('</script><b>');
	});
});

describe('what a part is given', () => {
	it.each([
		['bytes that are no text', [200, 201, 255, 1]],
		['bytes cut in the middle of a character', [200]],
		['bytes that are text', [65, 66]],
	])('reaches a client component as it is, also %s behind a promise', async (_name, bytes) => {
		const Chart = toClient(
			({ later }: { later: Promise<Uint8Array> }) => createElement('i', null, [...react.use(later)].join('-')),
			'chart-module',
			'Chart',
		);
		const part = createPart(async () => createElement(Chart, { later: Promise.resolve(new Uint8Array(bytes)) }));
		const html = await renderHtml(part);
		expect(html).toContain(`<i>${bytes.join('-')}</i>`);
		const scripts = [...html.matchAll(/<script type="application\/x-eco-flight"([^>]*)>(.*?)<\/script>/gs)];
		const sent = Buffer.concat(
			scripts.map(([, attributes, data]) =>
				Buffer.from(
					JSON.parse(data!) as string,
					attributes!.includes('data-eco-flight-base64') ? 'base64' : 'utf8',
				),
			),
		);
		expect(sent.includes(Buffer.from(bytes))).toBe(true);
	});

	it.each<[string, unknown, RegExp]>([
		['a Date', new Date(0), /Panel \(src\/panel\.tsx\) got a Date as props\.value/],
		['a Map', new Map(), /got a Map as props\.value/],
		['a function', () => undefined, /got a function as props\.value/],
		['an element', createElement('i'), /got a React element as props\.value/],
	])('refuses %s as a prop of both kinds of part', async (_name, value, message) => {
		const render: PartRender = async () => 'done';
		await expect(renderHtml(withFlight(render), { value })).rejects.toThrow(message);
		await expect(renderHtml(plain(render), { value })).rejects.toThrow(message);
	});

	it('is refused when it is children and the part takes none', async () => {
		const closed = { ...identity, takesChildren: false };
		const part = flight.createPart(
			closed,
			declare(async () => 'done'),
			false,
		);
		await expect(renderHtml(part, { children: 'slot' })).rejects.toThrow(
			/Panel \(src\/panel\.tsx\) got children, and its render does not take them/,
		);
	});

	it('takes elements as the children of a part with slots', async () => {
		const part = createPart(async (_props, { children }) => createElement('p', null, children));
		expect(await renderHtml(part, { children: createElement('i', null, 'slot') })).toContain('slot');
	});
});

describe('a Component with a lazy script in the output of a function or a refresh', () => {
	const lazy = (render: () => ReactNode) => {
		const component = eco.component<object, ReactNode>({
			integration: 'react',
			identity: { id: 'lazy', file: 'src/lazy.tsx', integration: 'react' },
			render,
		});
		setResolvedLazyTriggers(component.config!, [{ triggerId: 'eco-trigger-lazy', rules: [] }]);
		return component as unknown as ComponentType;
	};
	const Inner = () => createElement('p', null, 'inner');

	it.each([
		['another component', () => createElement(Inner)],
		['an element', () => createElement('p', null, 'inner')],
	])('is a client reference around it, when its root is %s', async (_name, render) => {
		const response = await flight.respond(
			createElement(lazy(render)),
			{
				signal: new AbortController().signal,
				end: () => undefined,
				leave: () => undefined,
				hasLeft: () => false,
			},
			identity,
		);
		const output = await response.text();
		expect(output).toContain('"eco-lazy-trigger"');
		expect(output).toContain('"LazyTrigger",[]]');
		expect(output).toContain('"triggerId":"eco-trigger-lazy"');
		expect(output).toContain('inner');
		expect(output).not.toMatch(/data-eco-trigger|eco-trigger-root|src.{1,3}lazy/);
	});
});

describe('a Component of another Integration', () => {
	const Badge = eco.component({
		integration: 'kitajs',
		identity: { id: 'badge', file: 'src/badge.kita.tsx', integration: 'kitajs' },
		render: () => '<b>badge</b>',
	}) as unknown as ComponentType;
	const refusal =
		'src/badge.kita.tsx, a Component of the kitajs Integration, cannot render inside Panel (src/panel.tsx)';

	/** Renders as a React Page does, whose runtime queues a Foreign Component as a token. */
	const renderPage = async (component: ComponentType<Record<string, unknown>>, children?: ReactNode) => {
		const { value } = await runWithComponentRenderContext(
			{
				currentIntegration: 'react',
				foreignChildRuntime: {
					interceptForeignChild: (input) => {
						refuseForeignComponent(input);
						return input.targetIntegration === 'kitajs'
							? { kind: 'resolved', value: 'queued-badge' }
							: undefined;
					},
				},
			},
			() => renderHtml(component, children === undefined ? {} : { children }),
		);
		return value;
	};

	it.each([
		['HTML only', plain],
		['Flight', withFlight],
	])('fails a Page whose part, sent as %s, renders it', async (_name, create) => {
		const Helper = () => createElement(Badge);
		for (const Rendered of [Badge, Helper]) {
			const part = create(async () => createElement('section', null, createElement(Rendered)));
			await expect(renderPage(part)).rejects.toThrow(refusal);
		}
	});

	it.each([
		['a refresh', () => createElement(async () => createElement(Badge))],
		['what a server function returns', () => createElement('section', null, createElement(Badge))],
	])('fails %s', async (_name, model) => {
		const logged = vi.spyOn(console, 'error').mockClear();
		const lifetime = {
			signal: new AbortController().signal,
			end: () => undefined,
			leave: () => undefined,
			hasLeft: () => false,
		};
		const response = await flight.respond(model(), lifetime, identity);
		expect(await response.text()).not.toContain('<b>badge</b>');
		expect(logged.mock.calls.flat().join(' ')).toContain(refusal);
	});

	it.each([
		['is ready', 0],
		['takes its time', 20],
	])('renders when the Page passes it as children to a part that %s', async (_name, delay) => {
		const part = createPart(async (_props, { children }) => {
			if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
			return createElement('section', null, children);
		});
		const subjects: unknown[] = [];
		const Probe = () => {
			subjects.push(getServerRenderSubject());
			return null;
		};
		const children = createElement(Fragment, null, createElement(Probe), createElement(Badge));
		expect(await renderPage(part, children)).toContain('<section>queued-badge</section>');
		expect(subjects).toEqual([undefined]);
	});
});

describe('what a Page throws', () => {
	const runtime = { react, reactDomServer, reactDomServerNode, reactDomStatic } as ReactRuntimeModules;
	const renderFinished = (element: ReactNode) => renderReactHtml(runtime, element, { label: 'Page' });
	const onError = vi.fn();
	const renderStreamed = (element: ReactNode) =>
		streamReactHtml(runtime, element, { renderId: 'eco-1', signal: new AbortController().signal, onError });
	const pages = [
		['HTML only', 'finished', plain, renderFinished],
		['HTML only', 'streamed', plain, renderStreamed],
		['Flight', 'finished', withFlight, renderFinished],
		['Flight', 'streamed', withFlight, renderStreamed],
	] as const;
	const later = () => new Promise((resolve) => setImmediate(resolve));

	it.each(pages)('answers the request, in a part sent as %s on a %s Page', async (_sent, _page, create, render) => {
		const logged = vi.spyOn(console, 'error').mockClear();
		onError.mockClear();
		for (const answer of [HttpError.NotFound('No such order'), Response.redirect('https://example.com/new')]) {
			const refuse = async () => {
				await later();
				throw answer;
			};
			const own = create(refuse);
			const nested = create(async () => createElement('section', null, createElement(refuse)));
			for (const Part of [own, nested]) {
				const twice = createElement('main', null, createElement(Part), createElement(Part));
				await expect(render(twice)).rejects.toBe(answer);
			}
		}
		expect(logged).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
	});

	it.each(pages)(
		'fails as it was thrown, in a part sent as %s on a %s Page',
		async (_sent, _page, create, render) => {
			const logged = vi.spyOn(console, 'error').mockClear();
			const failure = new RangeError('The database is gone');
			const Part = create(async () => {
				throw failure;
			});
			await expect(render(createElement('main', null, createElement(Part)))).rejects.toBe(failure);
			expect(logged.mock.calls.flat().join(' ')).toMatch(/digest \w{8}/);
		},
	);

	it('is logged once, with its digest, when a boundary of the Page catches it, and an answer gets a warning too', async () => {
		const missing = HttpError.NotFound('No such order');
		const failure = new RangeError('The database is gone');
		for (const [thrown, level] of [
			[missing, 'log'],
			[failure, 'error'],
		] as const) {
			const logged = { log: vi.spyOn(console, 'log'), error: vi.spyOn(console, 'error') };
			const warned = vi.spyOn(console, 'warn').mockReset();
			logged.log.mockReset();
			logged.error.mockReset();
			const Part = plain(async () => {
				await later();
				throw thrown;
			});
			const page = createElement(
				'main',
				null,
				createElement(Suspense, { fallback: createElement('i', null, 'none') }, createElement(Part)),
			);
			expect(await renderFinished(page)).toContain('<i>none</i>');
			expect(logged[level]).toHaveBeenCalledOnce();
			expect(logged[level].mock.calls.flat().join(' ')).toMatch(/digest \w{8}/);
			expect(logged[level === 'log' ? 'error' : 'log']).not.toHaveBeenCalled();
			expect(warned.mock.calls.flat().join(' ')).toMatch(
				level === 'log' ? /Throw it outside the boundary/ : /^$/,
			);

			onError.mockClear();
			const { frames } = await renderStreamed(page);
			for await (const _frame of frames);
			expect(onError).toHaveBeenCalledExactlyOnceWith(thrown, level === 'error');

			onError.mockClear();
			await renderReactHtml(runtime, page, { label: 'Page', onError });
			expect(onError).toHaveBeenCalledExactlyOnceWith(thrown, level === 'error');
		}
	});

	it('is logged without the target of a redirect, whose query can hold a token', async () => {
		const logged = vi.spyOn(console, 'log').mockReset();
		const redirect = Response.redirect('https://id.example.com/?token=SECRET');
		const Part = plain(() => Promise.reject(redirect));
		await expect(renderFinished(createElement('main', null, createElement(Part)))).rejects.toBe(redirect);
		expect(logged.mock.calls.flat().join(' ')).toMatch(/digest \w{8}\): 302$/);
	});

	it('leaves only a failure to report beside it', async () => {
		const logged = vi.spyOn(console, 'error').mockClear();
		onError.mockClear();
		const failure = new RangeError('The menu is gone');
		const fail = (error: Error) => async () => {
			throw error;
		};
		const page = createElement(
			'main',
			null,
			createElement(fail(HttpError.NotFound('first'))),
			createElement(fail(HttpError.NotFound('second'))),
			createElement(fail(failure)),
		);
		await expect(renderFinished(page)).rejects.toThrow('first');
		await expect(renderStreamed(page)).rejects.toThrow('first');
		await later();
		expect(logged).toHaveBeenCalledExactlyOnceWith(failure);
		expect(onError).toHaveBeenCalledExactlyOnceWith(failure, false);
	});
});

describe('the signal of a part', () => {
	it.each([
		['HTML only', plain],
		['Flight', withFlight],
	])('aborts with the page render, in a part sent as %s', async (_name, create) => {
		const visitor = new AbortController();
		let signal: AbortSignal | undefined;
		const part = create(async (_props, context) => {
			({ signal } = context);
			return 'done';
		});
		await runWithRenderSignal(visitor.signal, () => renderHtml(part));
		expect(signal!.aborted).toBe(false);
		visitor.abort();
		expect(signal!.aborted).toBe(true);
		await renderHtml(part);
		expect(signal!.aborted).toBe(false);
	});

	it('aborts with the call, in a part that another component renders', async () => {
		let signal: AbortSignal | undefined;
		const Nested = declare(
			(_props, context) =>
				new Promise<ReactNode>(() => {
					({ signal } = context);
				}),
		);
		/** A refresh, and a server function that returns JSX: the part is rendered after something was awaited. */
		const Outer = async () => {
			await Promise.resolve();
			return createElement(Nested);
		};
		const call = new AbortController();
		const lifetime = { signal: call.signal, end: () => undefined, leave: () => undefined, hasLeft: () => true };
		const response = await flight.respond(createElement(Outer), lifetime, identity);
		await vi.waitFor(() => expect(signal).toBeDefined());
		expect(signal!.aborted).toBe(false);
		call.abort();
		expect(signal!.aborted).toBe(true);
		await response.text();
	});

	it('logs a refresh that passed its time limit, and not one whose caller left', async () => {
		const logged = vi.spyOn(console, 'error').mockClear();
		const slow = () => createElement(async () => new Promise<ReactNode>(() => undefined));
		for (const left of [true, false]) {
			const limit = new AbortController();
			const lifetime = {
				signal: limit.signal,
				end: () => undefined,
				leave: () => undefined,
				hasLeft: () => left,
			};
			const response = await flight.respond(slow(), lifetime, identity);
			limit.abort(new Error('TOO_SLOW'));
			await response.text();
			expect(logged.mock.calls.flat().join(' ').includes('TOO_SLOW')).toBe(!left);
		}
	});

	it('lives as long as the response of a refresh, and is released with it', async () => {
		const end = vi.fn();
		const leave = vi.fn();
		const { signal } = new AbortController();
		const lifetime = { signal, end, leave, hasLeft: () => false };
		const response = await flight.respond(createElement('p', null, 'late'), lifetime, identity);
		expect(end).not.toHaveBeenCalled();
		expect(await response.text()).toContain('late');
		await vi.waitFor(() => expect(end).toHaveBeenCalledOnce());
		expect(leave).not.toHaveBeenCalled();
		const left = await flight.respond(createElement('p'), lifetime, identity);
		await left.body!.cancel();
		await vi.waitFor(() => expect(end).toHaveBeenCalledTimes(2));
		expect(leave).toHaveBeenCalledOnce();
	});
});

describe('browser code in a part', () => {
	const Dead = () => {
		const [count, setCount] = serverReact.useState(0);
		return createElement('button', { onClick: () => setCount(count + 1) }, count);
	};
	const Themed = () => createElement('p', null, typeof serverReact.createContext('light'));
	const Spread = () => createElement('button', { ...{ onClick: () => undefined } }, 'Buy');

	it.each([
		['sent as HTML only', plain],
		['sent as Flight', withFlight],
	])('is an error that names the component and the fix, in a part %s', async (_name, create) => {
		const render = (component: () => ReactNode) => renderHtml(create(async () => createElement(component)));
		await expect(render(Dead)).rejects.toThrow(/^Dead uses useState\(\).*an island: .*island: true/);
		await expect(render(Themed)).rejects.toThrow(/^Themed uses createContext\(\).*island: true/);
		await expect(render(Spread)).rejects.toThrow(
			/^(?:Spread|A component in Panel) uses onClick on <button>.*island: true/,
		);
	});
});

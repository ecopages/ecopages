import { eco } from '@ecopages/core';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { Writable } from 'node:stream';
import { path } from '@ecopages/file-system/path';
import { createElement, Fragment, useState, type ComponentType, type ReactNode } from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setResolvedLazyTriggers } from '../../../../../core/src/eco/component-internal-state.ts';
import { runWithRenderSignal } from '../../render/render-signal.ts';
import { writeFlightModule } from '../build/flight-module.ts';
import { markClientReference } from './client-reference.ts';
import { createFlightRuntime, type FlightRenderer, type FlightRuntime, type PartRender } from './flight-server.ts';
import { createServerPart } from './server-part.ts';
import { refuseForeignComponent } from './foreign-component.ts';
import { getServerRenderSubject } from './inside-flight.ts';
import { runWithComponentRenderContext } from '../../../../../core/src/eco/component-render-context.ts';

const workDir = mkdtempSync(path.join(os.tmpdir(), 'flight-server-'));
const identity = { id: 'part', name: 'Panel', file: 'src/panel.tsx' };
let flight: FlightRuntime;

function renderHtml(
	component: ComponentType<Record<string, unknown>>,
	props: Record<string, unknown> = {},
): Promise<string> {
	return new Promise((resolve, reject) => {
		let html = '';
		const stream = renderToPipeableStream(createElement('main', null, createElement(component, props)), {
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
		});
	});
}

beforeAll(async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const app = { absolutePaths: { workDir } } as unknown as Parameters<typeof writeFlightModule>[0];
	const module = await writeFlightModule(app);
	const renderer = path.join(path.dirname(module), 'flight-renderer.js');
	flight = createFlightRuntime((await import(/* @vite-ignore */ path.toFileUrl(renderer).href)) as FlightRenderer);
}, 30_000);

afterAll(() => rmSync(workDir, { recursive: true, force: true }));

describe('a part with a client component', () => {
	it('is HTML with its Flight output, which names the component and holds none of its code', async () => {
		const Counter = markClientReference(
			function Counter() {
				const [count] = useState(4);
				return createElement('button', null, count);
			},
			'counter-module',
			'Counter',
		);
		const part = flight.createPart(identity, async () => createElement('p', null, createElement(Counter)));
		const html = await renderHtml(part);
		expect(html).toContain('<p><button>4</button></p>');
		expect(html).toContain(String.raw`I[\"counter-module\",\"Counter\",[]]`);
		expect(html).toMatch(/<script type="application\/x-eco-flight"[^>]*data-eco-flight-last="">/);
	});

	it('holds a prop and a text as text, whatever they look like', async () => {
		const hostile = `</script><b> "quoted" '\u2028\u2029 <!-- __react_foreign_subtree__root__1__ ___`;
		const Label = markClientReference(
			({ label }: { label: string }) => createElement('i', { title: label }),
			'label-module',
			'Label',
		);
		const part = flight.createPart(identity, async () =>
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

	it('cannot end its script element early', async () => {
		const part = flight.createPart(identity, async () => createElement('p', null, '</script><b>'));
		const data = /<script type="application\/x-eco-flight"[^>]*>(.*?)<\/script>/s.exec(await renderHtml(part))?.[1];
		expect(JSON.parse(data!)).toContain('</script><b>');
	});
});

describe('props that do not reach the browser as they are', () => {
	const island = (render: (props: Record<string, unknown>) => ReactNode) =>
		markClientReference(render, 'binary-module', 'Chart');
	const Chart = island(() => createElement('i'));

	it.each<[string, unknown]>([
		['a typed array', new Uint8Array([200, 201, 255, 1])],
		['an ArrayBuffer', new ArrayBuffer(4)],
		['a Blob', new Blob(['x'])],
	])('names the island and the prop that got %s', async (_name, points) => {
		const part = flight.createPart(identity, async () => createElement(Chart, { data: [{ points }] }));
		await expect(renderHtml(part)).rejects.toThrow(/^Chart got binary data as props\.data\.0\.points/);
	});

	it.each([
		['that are no text', [200, 201, 255, 1]],
		['cut in the middle of a character at the very end', [200]],
	])('refuses bytes %s that hide in a promise', async (_name, bytes) => {
		const later = Promise.resolve(new Uint8Array(bytes));
		const part = flight.createPart(identity, async () => createElement(Chart, { later }));
		await expect(renderHtml(part)).rejects.toThrow(/sent binary data|got binary data/);
	});

	it('leaves alone the arguments of a function that is no component', () => {
		const module: Record<string, unknown> = { size: (value: Uint8Array) => value.length };
		const size = markClientReference(module.size, 'size-module', 'size') as (value: Uint8Array) => number;
		expect(size(new Uint8Array(3))).toBe(3);
	});

	it.each<[string, unknown, RegExp]>([
		['a Date', new Date(0), /Panel \(src\/panel\.tsx\) got a Date as props\.value/],
		['a Map', new Map(), /got a Map as props\.value/],
		['a function', () => undefined, /got a function as props\.value/],
		['an element', createElement('i'), /got a React element as props\.value/],
	])('refuses %s as a prop of both kinds of part', async (_name, value, message) => {
		const render: PartRender = async () => 'done';
		await expect(renderHtml(flight.createPart(identity, render), { value })).rejects.toThrow(message);
		await expect(renderHtml(createServerPart(identity, render), { value })).rejects.toThrow(message);
	});

	it('takes elements as the children of a part with slots', async () => {
		const part = flight.createPart(identity, async (_props, { children }) => createElement('p', null, children));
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
		['HTML only', (render: PartRender) => createServerPart(identity, render)],
		['Flight', (render: PartRender) => flight.createPart(identity, render)],
	])('fails a Page whose part, sent as %s, renders it', async (_name, create) => {
		const Helper = () => createElement(Badge);
		for (const Rendered of [Badge, Helper]) {
			const part = create(async () => createElement('section', null, createElement(Rendered)));
			await expect(renderPage(part)).rejects.toThrow(refusal);
		}
	});

	it.each([
		['a refresh', () => flight.renderPart(async () => createElement(Badge), {}, new AbortController().signal)],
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
		const part = flight.createPart(identity, async (_props, { children }) => {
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

describe('the signal of a part', () => {
	it.each([
		['HTML only', (render: PartRender) => createServerPart(identity, render)],
		['Flight', (render: PartRender) => flight.createPart(identity, render)],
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

	it.each([
		['HTML only', (render: PartRender) => createServerPart(identity, render)],
		['Flight', (render: PartRender) => flight.createPart(identity, render)],
	])('aborts with the call, in a part sent as %s that another renders', async (_name, create) => {
		let signal: AbortSignal | undefined;
		const Nested = create(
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
		const [count, setCount] = useState(0);
		return createElement('button', { onClick: () => setCount(count + 1) }, count);
	};
	const Spread = () => createElement('button', { ...{ onClick: () => undefined } }, 'Buy');
	const plain = (render: PartRender) => createServerPart(identity, render);
	const withFlight = (render: PartRender) => flight.createPart(identity, render);

	it.each([
		['sent as HTML only', plain],
		['sent as Flight', withFlight],
	])('is an error that names the component and the fix, in a part %s', async (_name, create) => {
		const render = (component: () => ReactNode) => renderHtml(create(async () => createElement(component)));
		await expect(render(Dead)).rejects.toThrow(/^Dead uses useState\(\).*an island: .*island: true/);
		await expect(render(Spread)).rejects.toThrow(
			/^(?:Spread|A component in Panel) uses onClick on <button>.*island: true/,
		);
	});
});

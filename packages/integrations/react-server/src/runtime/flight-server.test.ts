import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { Writable } from 'node:stream';
import { path } from '@ecopages/file-system/path';
import { createElement, useState, type ComponentType, type ReactNode } from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runWithRenderSignal } from '@ecopages/react/render-signal';
import { writeFlightModule } from '../build/flight-module.ts';
import { markClientReference } from './client-reference.ts';
import { createFlightRuntime, type FlightRenderer, type FlightRuntime, type PartRender } from './flight-server.ts';
import { createServerPart } from './server-part.ts';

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

	it('cannot end its script element early', async () => {
		const part = flight.createPart(identity, async () => createElement('p', null, '</script><b>'));
		const data = /<script type="application\/x-eco-flight"[^>]*>(.*?)<\/script>/s.exec(await renderHtml(part))?.[1];
		expect(JSON.parse(data!)).toContain('</script><b>');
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

	it('logs a refresh that passed its time limit, and not one whose caller left', async () => {
		const logged = vi.spyOn(console, 'error').mockClear();
		const slow = () => createElement(async () => new Promise<ReactNode>(() => undefined));
		for (const left of [true, false]) {
			const limit = new AbortController();
			const response = flight.respond(slow(), {
				signal: limit.signal,
				end: () => undefined,
				hasLeft: () => left,
			});
			limit.abort(new Error('TOO_SLOW'));
			await response.text();
			expect(logged.mock.calls.flat().join(' ').includes('TOO_SLOW')).toBe(!left);
		}
	});

	it('lives as long as the response of a refresh, and is released with it', async () => {
		const end = vi.fn();
		const { signal } = new AbortController();
		const response = flight.respond(createElement('p', null, 'late'), { signal, end, hasLeft: () => false });
		expect(end).not.toHaveBeenCalled();
		expect(await response.text()).toContain('late');
		await vi.waitFor(() => expect(end).toHaveBeenCalledOnce());
		const left = flight.respond(createElement('p'), { signal, end, hasLeft: () => false });
		await left.body!.cancel();
		await vi.waitFor(() => expect(end).toHaveBeenCalledTimes(2));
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

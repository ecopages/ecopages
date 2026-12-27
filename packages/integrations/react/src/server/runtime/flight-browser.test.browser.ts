import { createElement, use } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bumpMountGeneration } from '../../hydration/browser/page-runtime.ts';
import { flightPartReference, registerClientModule } from './flight-browser.ts';
import { encodeFlightText } from './flight-data.ts';
import { getServerPartKey } from './part-key.ts';

let release: () => void;
let released: Promise<void>;
const clicked: unknown[] = [];
const rendered: unknown[] = [];

function Buy({ id }: { id: string }) {
	rendered.push(id);
	if (id === 'A') use(released);
	return createElement('button', { onClick: () => clicked.push(id) }, 'Buy');
}
registerClientModule('flight-browser-test', { Buy });

const Product = flightPartReference('product', 'Product', false);
let root: Root | undefined;

beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	released = new Promise((resolve) => (release = resolve));
});

afterEach(() => {
	root?.unmount();
	root = undefined;
	document.body.innerHTML = '';
});

/** Hydrates the server HTML of a Page with one part, as the first element of its root. */
function hydrate(id: string): Root {
	const output = `1:I["flight-browser-test","Buy",[]]\n0:["$","$L1",null,{"id":"${id}"}]\n`;
	const container = document.createElement('div');
	container.innerHTML = `<button>Buy</button><script type="application/x-eco-flight" data-eco-flight="_R_0_" data-eco-flight-key="${getServerPartKey('product', { id })}" data-eco-flight-index="0" data-eco-flight-last=""></script>`;
	container.querySelector('script')!.textContent = encodeFlightText(output);
	document.body.replaceChildren(container);
	/** Unmounting a root that has not hydrated is an error React recovers from, as it does when a Page is left. */
	return hydrateRoot(container, createElement(Product, { id }), { onRecoverableError: () => undefined });
}

describe('binary data in the output of a part', () => {
	it('reaches the client component as the bytes the server sent, between pieces of text', async () => {
		const bytes = [200, 201, 255, 0, 60, 1];
		const Chart = ({ data }: { data: Uint8Array }) => createElement('i', null, [...data].join('-'));
		registerClientModule('flight-browser-binary-test', { Chart });
		const pieces = [
			{ data: `1:I["flight-browser-binary-test","Chart",[]]\n2:o6,`, attributes: '' },
			{ data: btoa(String.fromCharCode(...bytes)), attributes: 'data-eco-flight-base64=""' },
			{ data: `0:["$","$L1",null,{"data":"$2"}]\n`, attributes: 'data-eco-flight-last=""' },
		];
		const container = document.createElement('div');
		container.innerHTML = `<i>${bytes.join('-')}</i>${pieces
			.map(
				({ attributes }, index) =>
					`<script type="application/x-eco-flight" data-eco-flight="_R_0_" data-eco-flight-key="${getServerPartKey('chart', {})}" data-eco-flight-index="${index}" ${attributes}></script>`,
			)
			.join('')}`;
		for (const [index, script] of container.querySelectorAll('script').entries()) {
			script.textContent = encodeFlightText(pieces[index]!.data);
		}
		document.body.replaceChildren(container);
		const problems: unknown[] = [];
		root = hydrateRoot(container, createElement(flightPartReference('chart', 'Chart', false), {}), {
			onRecoverableError: (error) => problems.push(error),
		});
		await expect.poll(() => container.querySelector('i')?.textContent).toBe(bytes.join('-'));
		expect(problems).toEqual([]);
	});
});

describe('a part with no refresh that gets new props in the browser', () => {
	it('renders empty and says why, and the rest of the Page works', async () => {
		const container = document.body.appendChild(document.createElement('div'));
		root = createRoot(container);
		root.render(createElement('main', null, createElement(Product, { id: 'new' }), 'The rest'));

		await expect.poll(() => container.innerHTML).toBe('<main>The rest</main>');
		expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Product got new props in the browser'));
	});
});

describe('a Page left while a part of it hydrates', () => {
	it('gives the next Page no output of the part it did not commit', async () => {
		const first = hydrate('A');
		await vi.waitFor(() => expect(rendered).toContain('A'));
		first.unmount();
		release();
		root = hydrate('B');
		await expect.poll(() => rendered).toContain('B');
		document.querySelector('button')!.click();
		await expect.poll(() => clicked).toEqual(['B']);
	});

	it('asks again for a part only the browser renders, and not for its old answer', async () => {
		const fetched = vi.spyOn(window, 'fetch').mockImplementation(() => new Promise<Response>(() => undefined));
		const Live = flightPartReference('live', 'Live', true);
		const render = () => {
			const container = document.body.appendChild(document.createElement('div'));
			const next = createRoot(container);
			next.render(createElement(Live, { id: 'A' }));
			return next;
		};
		const first = render();
		await expect.poll(() => fetched.mock.calls.length).toBe(1);
		first.unmount();
		bumpMountGeneration();
		root = render();
		await expect.poll(() => fetched.mock.calls.length).toBe(2);
	});
});

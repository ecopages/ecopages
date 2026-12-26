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

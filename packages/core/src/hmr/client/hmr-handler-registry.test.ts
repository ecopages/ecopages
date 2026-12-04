import { afterEach, describe, expect, it } from 'vitest';
import { getHmrHandlerPaths, getHmrHandlers, registerHmrHandler, toHmrModulePath } from './hmr-handler-registry.ts';

const unregisters: Array<() => void> = [];

function register(moduleUrl: string, handler: () => void): () => void {
	const unregister = registerHmrHandler(moduleUrl, handler);
	unregisters.push(unregister);
	return unregister;
}

afterEach(() => {
	for (const unregister of unregisters.splice(0)) unregister();
});

describe('registerHmrHandler', () => {
	it('keys a module by its path, whatever query or origin its URL carries', () => {
		const handler = () => {};
		register('/assets/__eco_dev__/pages/index.js?v=abc', handler);

		expect(getHmrHandlers('/assets/__eco_dev__/pages/index.js')).toEqual([handler]);
		expect(getHmrHandlers('http://localhost:3000/assets/__eco_dev__/pages/index.js?t=1')).toEqual([handler]);
		expect(toHmrModulePath('http://localhost:3000/assets/__eco_dev__/a.js?t=1#x')).toBe('/assets/__eco_dev__/a.js');
	});

	it('keeps every handler of a module, in registration order, until each is removed', () => {
		const first = () => {};
		const second = () => {};
		const removeFirst = register('/assets/__eco_dev__/components/clicker.js', first);
		register('/assets/__eco_dev__/components/clicker.js?v=2', second);

		expect(getHmrHandlers('/assets/__eco_dev__/components/clicker.js')).toEqual([first, second]);

		removeFirst();

		expect(getHmrHandlers('/assets/__eco_dev__/components/clicker.js')).toEqual([second]);
	});

	it('forgets a module path once its last handler is removed', () => {
		const remove = register('/assets/__eco_dev__/islands/counter.js', () => {});
		expect(getHmrHandlerPaths()).toContain('/assets/__eco_dev__/islands/counter.js');

		remove();
		remove();

		expect(getHmrHandlerPaths()).not.toContain('/assets/__eco_dev__/islands/counter.js');
	});
});

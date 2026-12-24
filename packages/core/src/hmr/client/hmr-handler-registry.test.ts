import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEV_RECOVER_EVENT } from '../dev-recovery-events.ts';
import {
	getHmrHandlers,
	recordUnhandledUpdate,
	recordUpdate,
	registerHmrHandler,
	reloadIfModuleIsOutdated,
	toHmrModulePath,
	watchModuleImport,
} from './hmr-handler-registry.ts';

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

	it('reloads the page when it takes a module at an earlier version than an update no handler took', () => {
		const page = new EventTarget();
		vi.stubGlobal('window', page);
		const reload = vi.fn();
		page.addEventListener(DEV_RECOVER_EVENT, reload);
		const module = '/assets/__eco_dev__/components/late.js';
		recordUnhandledUpdate(`${module}?v=10&g=a.1`);
		recordUnhandledUpdate(`${module}?v=9&g=a.1`);

		register(`${module}?v=10&g=a.1`, () => {});
		register('/assets/__eco_dev__/components/other.js?v=9', () => {});
		expect(reload).not.toHaveBeenCalled();

		register(`${module}?v=9&g=a.1`, () => {});
		expect(reload).toHaveBeenCalledTimes(1);

		reloadIfModuleIsOutdated(`${module}?v=9&g=a.1`);
		expect(reload).toHaveBeenCalledTimes(2);
	});

	it('reloads the page when an update of a module arrived while it was imported at a URL without a version', () => {
		const page = new EventTarget();
		vi.stubGlobal('window', page);
		const reload = vi.fn();
		page.addEventListener(DEV_RECOVER_EVENT, reload);
		const module = '/assets/__eco_dev__/components/island.js';
		recordUpdate(`${module}?v=2`);

		const afterImport = watchModuleImport(module);
		recordUpdate('/assets/__eco_dev__/components/other.js?v=3');
		afterImport();
		expect(reload).not.toHaveBeenCalled();

		recordUpdate(`${module}?v=3`);
		afterImport();
		expect(reload).toHaveBeenCalledTimes(1);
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
		expect(getHmrHandlers('/assets/__eco_dev__/islands/counter.js')).toHaveLength(1);

		remove();
		remove();

		expect(getHmrHandlers('/assets/__eco_dev__/islands/counter.js')).toEqual([]);
	});
});

import { afterEach, expect, it, vi } from 'vitest';
import { type LateIslandsOptions, startLateIslands } from './late-islands.ts';

const LATE = 'data-late';
const READY = 'data-ready';

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

let started = 0;

/** Starts one island with a button that counts its clicks. */
function start(trigger: object, options: Pick<LateIslandsOptions, 'loadHydration' | 'wasUsed' | 'onLoadFailed'>) {
	const host = document.createElement('div');
	host.setAttribute(LATE, '/island.js');
	host.setAttribute('data-trigger', JSON.stringify(trigger));
	const button = document.createElement('button');
	const onClick = vi.fn();
	button.addEventListener('click', onClick);
	host.append(button);
	document.body.append(host);
	startLateIslands({
		scriptId: `late-islands-${++started}`,
		lateModuleAttribute: LATE,
		triggerAttribute: 'data-trigger',
		moduleAttribute: READY,
		...options,
	});
	return { host, button, onClick };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

it('tries a failed load again on the next click, and not by itself', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const hydrateHost = vi.fn(async () => {});
	const loadHydration = vi.fn(async () => hydrateHost).mockRejectedValueOnce(new Error('offline'));
	const { host, button, onClick } = start({ 'on:interaction': 'click' }, { loadHydration });

	button.click();
	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(1));
	await settle();
	expect(loadHydration).toHaveBeenCalledTimes(1);
	expect(host.getAttribute(LATE)).toBe('/island.js');
	expect(host.hasAttribute(READY)).toBe(false);

	button.click();
	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(2));
	expect(hydrateHost).toHaveBeenCalledExactlyOnceWith(host);
	expect(host.getAttribute(READY)).toBe('/island.js');
	expect(host.hasAttribute(LATE)).toBe(false);
});

it('reports a failed load once the click held for it is replayed', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const loadHydration = vi.fn(async () => async () => {}).mockRejectedValueOnce(new Error('offline'));
	const calls: string[] = [];
	const onLoadFailed = vi.fn(() => void calls.push('failed'));
	const { host, button } = start({ 'on:interaction': 'click' }, { loadHydration, onLoadFailed });
	button.addEventListener('click', () => calls.push('click'));

	button.click();

	await vi.waitFor(() => expect(onLoadFailed).toHaveBeenCalledExactlyOnceWith(host));
	expect(calls).toEqual(['click', 'failed']);
});

it('hydrates nothing for a host that leaves the page while its code loads, and leaves it as it was', async () => {
	const load = Promise.withResolvers<() => Promise<void>>();
	const hydrateHost = vi.fn(async () => {});
	const loadHydration = vi.fn(() => load.promise);
	const { host, button } = start({ 'on:interaction': 'click' }, { loadHydration });
	button.click();
	await vi.waitFor(() => expect(loadHydration).toHaveBeenCalled());

	host.remove();
	load.resolve(hydrateHost);
	await settle();

	expect(hydrateHost).not.toHaveBeenCalled();
	expect(host.getAttribute(LATE)).toBe('/island.js');
	expect(host.hasAttribute(READY)).toBe(false);
});

it('starts a host that was used before at once, also in a busy browser, and keeps the clicks made while it loads', async () => {
	vi.spyOn(window, 'requestIdleCallback').mockReturnValue(1);
	const load = Promise.withResolvers<() => Promise<void>>();
	const loadHydration = vi.fn(() => load.promise);
	const { button, onClick } = start({ 'on:interaction': 'keydown' }, { loadHydration, wasUsed: () => true });
	await vi.waitFor(() => expect(loadHydration).toHaveBeenCalled());

	button.click();
	await settle();
	expect(onClick).not.toHaveBeenCalled();
	load.resolve(async () => {});

	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(1));
});

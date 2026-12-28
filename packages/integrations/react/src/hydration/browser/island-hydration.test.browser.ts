import {
	EARLY_CLICK_RECORDER,
	EARLY_CLICKS_ATTRIBUTE,
	hasEarlyEvents,
	recordEarlyEvents,
} from '../../../../../core/src/client/early-events.ts';
import { createElement, use, useEffect, useLayoutEffect, useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { ECO_HYDRATED_ATTRIBUTE, ISLAND_MODULE_ATTRIBUTE } from '../../bundling/bootstrap-package-paths.ts';
import { bootIslands, type IslandReactRuntime } from './island-hydration.ts';

const runtime = { hydrateRoot, createElement, useEffect, useLayoutEffect } as unknown as IslandReactRuntime;
const island = { Island: () => createElement('button', { type: 'button' }, 'like') };

function addHost(moduleUrl: string): HTMLElement {
	const host = document.createElement('eco-island');
	host.setAttribute('data-eco-island', '');
	host.setAttribute(ISLAND_MODULE_ATTRIBUTE, moduleUrl);
	host.innerHTML = '<button type="button">like</button>';
	document.body.append(host);
	return host;
}

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

it('hydrates one host while the module of a neighbour is slow and that of another fails', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const importModule = vi.fn(async (url: string) => {
		if (url === '/failing.js') throw new Error('offline');
		return url === '/slow.js' ? new Promise<never>(() => {}) : island;
	});
	const hydrateIslandHost = bootIslands({ runtime, importModule });
	const failing = addHost('/failing.js');
	const slow = addHost('/slow.js');
	const host = addHost('/island.js');

	await hydrateIslandHost(host);

	expect(host.getAttribute(ECO_HYDRATED_ATTRIBUTE)).toBe('true');
	expect(failing.hasAttribute(ECO_HYDRATED_ATTRIBUTE)).toBe(false);
	expect(slow.hasAttribute(ECO_HYDRATED_ATTRIBUTE)).toBe(false);
});

it('lets go of an island that leaves the page while it waits for data', async () => {
	const data = new Promise<string>(() => {});
	const Waiting = () => createElement('p', null, use(data));
	const hydrateRootSpy = vi.fn(runtime.hydrateRoot);
	const hydrateIslandHost = bootIslands({
		runtime: { ...runtime, hydrateRoot: hydrateRootSpy },
		importModule: async () => ({ Waiting }),
	});
	const host = addHost('/waiting.js');
	host.setAttribute(EARLY_CLICKS_ATTRIBUTE, '');
	host.innerHTML = '<p>server</p>';
	host.querySelector('p')!.click();
	expect(hasEarlyEvents(host)).toBe(true);
	const ready = hydrateIslandHost(host);
	await expect.poll(() => hydrateRootSpy).toHaveBeenCalledOnce();

	host.remove();

	await ready;
	expect(host.hasAttribute(ECO_HYDRATED_ATTRIBUTE)).toBe(false);
	expect(hasEarlyEvents(host)).toBe(false);
});

it('hydrates in a browser without Promise.withResolvers', async () => {
	vi.spyOn(Promise, 'withResolvers').mockImplementation(() => {
		throw new TypeError('Promise.withResolvers is not a function');
	});
	const hydrateIslandHost = bootIslands({ runtime, importModule: async () => island });
	const host = addHost('/island.js');

	await hydrateIslandHost(host);

	expect(host.getAttribute(ECO_HYDRATED_ATTRIBUTE)).toBe('true');
});

/** Counts its clicks from the count of the render before, so two clicks between renders would count as one. */
function Counter() {
	const [count, setCount] = useState(0);
	return createElement('button', { type: 'button', onClick: () => setCount(count + 1) }, count);
}

beforeAll(() => {
	const script = document.createElement('script');
	script.textContent = EARLY_CLICK_RECORDER;
	document.head.append(script);
});

function addRecordedCounter(moduleUrl: string) {
	const host = addHost(moduleUrl);
	host.setAttribute(EARLY_CLICKS_ATTRIBUTE, '');
	host.innerHTML = '<button type="button">0</button>';
	return { host, button: host.querySelector('button')! };
}

it('replays the clicks made before an island hydrated, each after the render of the one before', async () => {
	const hydrateIslandHost = bootIslands({ runtime, importModule: async () => ({ Counter }) });
	const { host, button } = addRecordedCounter('/counter.js');
	button.click();
	button.click();

	await hydrateIslandHost(host);

	await expect.poll(() => button.textContent).toBe('2');
});

it('counts a click made while React hydrates the island once', async () => {
	const { host, button } = addRecordedCounter('/counter.js');
	const hydrateIslandHost = bootIslands({
		runtime: {
			...runtime,
			hydrateRoot: (...args: Parameters<IslandReactRuntime['hydrateRoot']>) => {
				const root = runtime.hydrateRoot(...args);
				queueMicrotask(() => button.click());
				return root;
			},
		},
		importModule: async () => ({ Counter }),
	});

	await hydrateIslandHost(host);
	await new Promise((resolve) => setTimeout(resolve, 50));

	expect(button.textContent).toBe('1');
});

it('answers what is typed and focused while React hydrates the island once', async () => {
	const answered: string[] = [];
	const { host, button } = addRecordedCounter('/keys.js');
	const Keys = () =>
		createElement(
			'button',
			{
				type: 'button',
				onKeyDown: (event: KeyboardEvent) => answered.push(event.key),
				onFocus: () => answered.push('focus'),
			},
			0,
		);
	const press = (key: string) => button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
	button.click();
	recordEarlyEvents(host, ['keydown', 'focusin'], new AbortController().signal);
	const hydrateIslandHost = bootIslands({
		runtime: {
			...runtime,
			hydrateRoot: (...args: Parameters<IslandReactRuntime['hydrateRoot']>) => {
				const root = runtime.hydrateRoot(...args);
				queueMicrotask(() => {
					button.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
					press('Enter');
				});
				return root;
			},
		},
		importModule: async () => ({ Keys }),
	});
	press('ArrowDown');

	await hydrateIslandHost(host);
	await expect.poll(() => answered).toEqual(expect.arrayContaining(['ArrowDown', 'focus']));
	press('End');

	expect(answered.toSorted()).toEqual(['ArrowDown', 'End', 'Enter', 'focus']);
});

it('answers a click between the first commit and its passive effects once', async () => {
	const onClick = vi.fn();
	const { host, button } = addRecordedCounter('/effects.js');
	const Counter = () => {
		useLayoutEffect(() => queueMicrotask(() => button.click()), []);
		return createElement('button', { type: 'button', onClick }, 0);
	};
	const hydrateIslandHost = bootIslands({ runtime, importModule: async () => ({ Counter }) });

	await hydrateIslandHost(host);
	await expect.poll(() => host.getAttribute(ECO_HYDRATED_ATTRIBUTE)).toBe('true');
	await new Promise((resolve) => setTimeout(resolve, 50));

	expect(onClick).toHaveBeenCalledTimes(1);
});

it('records no clicks any more on an island whose module failed to load', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const { host, button } = addRecordedCounter('/missing.js');
	button.click();
	expect(hasEarlyEvents(host)).toBe(true);

	bootIslands({ runtime, importModule: () => Promise.reject(new Error('offline')) });

	await expect.poll(() => hasEarlyEvents(host)).toBe(false);
	button.click();
	expect(hasEarlyEvents(host)).toBe(false);
	vi.restoreAllMocks();
});

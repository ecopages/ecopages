import { createElement, useEffect } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ECO_HYDRATED_ATTRIBUTE, ISLAND_MODULE_ATTRIBUTE } from '../../bundling/bootstrap-package-paths.ts';
import { bootIslands, type IslandReactRuntime } from './island-hydration.ts';

const runtime = { hydrateRoot, createElement, useEffect } as unknown as IslandReactRuntime;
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
	addHost('/failing.js');
	addHost('/slow.js');
	const host = addHost('/island.js');

	await hydrateIslandHost(host);

	expect(host.getAttribute(ECO_HYDRATED_ATTRIBUTE)).toBe('true');
	expect(importModule.mock.calls).toEqual([['/island.js']]);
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

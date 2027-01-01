import { afterEach, expect, it, vi } from 'vitest';
import { buildGlobalInjectorMapScript } from '../eco/global-injector-map.ts';
import type { LazyTriggerRule } from '../types/contracts.ts';
import { getDocumentNonce } from './document-nonce.ts';
import { applyPartial, PartialResponseError } from './apply-partial.ts';
import { startGlobalInjector, stopGlobalInjector } from './global-injector-runtime.ts';
import { registerIslandAdapter } from './island-lifecycle.ts';

const cleanups: (() => void)[] = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	document.body.replaceChildren();
});

function asset(content: string, type: string) {
	const url = URL.createObjectURL(new Blob([content], { type }));
	cleanups.push(() => {
		document.head.querySelector(`[href="${url}"], [src="${url}"]`)?.remove();
		URL.revokeObjectURL(url);
	});
	return url;
}

it('loads a stylesheet before insertion and reuses it on repeated swaps', async () => {
	const url = asset('.partial-color { color: rgb(12, 34, 56); }', 'text/css');
	const container = document.createElement('main');
	document.body.append(container);
	const colors: string[] = [];
	const observer = new MutationObserver(() => {
		colors.push(getComputedStyle(container.firstElementChild!).color);
	});
	observer.observe(container, { childList: true });
	cleanups.push(() => observer.disconnect());

	const data = { html: '<div class="partial-color">content</div>', assets: { styles: [url], scripts: [] } };
	await applyPartial(container, data);
	await applyPartial(container, data);

	expect(colors).toEqual(['rgb(12, 34, 56)', 'rgb(12, 34, 56)']);
	expect(document.head.querySelectorAll(`link[href="${url}"]`)).toHaveLength(1);
});

it('reuses a server-rendered stylesheet the HMR client refreshed', async () => {
	const link = document.createElement('link');
	link.rel = 'stylesheet';
	link.href = asset('.partial-color { color: rgb(12, 34, 56); }', 'text/css');
	link.setAttribute('data-eco-hmr-href', '/assets/partial-refreshed.css');
	document.head.append(link);
	const container = document.createElement('main');
	document.body.append(container);

	await applyPartial(container, {
		html: '<p>content</p>',
		assets: { styles: ['/assets/partial-refreshed.css'], scripts: [] },
	});

	expect(container.textContent).toBe('content');
	expect(document.head.querySelector('link[href="/assets/partial-refreshed.css"]')).toBeNull();
});

it.each([
	['inner', ['new']],
	['append', ['old', 'new']],
	['prepend', ['new', 'old']],
] as const)('inserts a table row using the %s swap', async (swap, rows) => {
	document.body.innerHTML = '<table><tbody><tr><td>old</td></tr></tbody></table>';
	const body = document.querySelector('tbody')!;

	await applyPartial(
		body,
		'<template data-eco-assets=\'{"styles":[],"scripts":[]}\'></template><tr><td>new</td></tr>',
		{ swap },
	);

	expect([...body.rows].map((row) => row.textContent)).toEqual(rows);
	expect(body.querySelector('template')).toBeNull();
});

it('replaces its outer target and mounts all incoming sibling hosts in one batch', async () => {
	const mount = vi.fn(async (_hosts: HTMLElement[]) => {});
	const unmount = vi.fn();
	const adapter = registerIslandAdapter({ selector: '[data-swap-host]', mount, unmount });
	cleanups.push(adapter.dispose);
	document.body.innerHTML = '<ul><li data-swap-host>old</li></ul>';
	const target = document.querySelector('li')!;
	await adapter.mount();

	await applyPartial(target, '<li data-swap-host>first</li><li data-swap-host>second</li>', { swap: 'outer' });

	expect(unmount).toHaveBeenCalledExactlyOnceWith(target);
	expect(mount.mock.calls.map(([hosts]) => hosts.map((host) => host.textContent))).toEqual([
		['old'],
		['first', 'second'],
	]);
});

it('parses declarative shadow roots and runs only marked inline hydration scripts with the live nonce', async () => {
	const nonce = document.createElement('script');
	nonce.setAttribute('nonce', 'document-nonce');
	document.head.prepend(nonce);
	expect(getDocumentNonce()).toBe('document-nonce');
	cleanups.push(() => nonce.remove());
	const container = document.createElement('main');
	document.body.append(container);

	await applyPartial(
		container,
		new Response(
			'<div id="shadow-host"><template shadowrootmode="open"><span>shadow content</span></template></div>' +
				'<script nonce="partial-nonce" data-eco-partial-hydration>document.body.dataset.hydration = document.currentScript.nonce</script>' +
				'<script>document.body.dataset.unrelated = "executed"</script>' +
				'<script data-eco-partial-hydration>document.body.dataset.foreignNonce = "executed"</script>',
			{ headers: { 'Content-Security-Policy': "script-src 'nonce-partial-nonce'" } },
		),
	);

	expect(container.querySelector('#shadow-host')?.shadowRoot?.textContent).toBe('shadow content');
	expect(document.body.dataset.unrelated).toBeUndefined();
	expect(document.body.dataset.foreignNonce).toBeUndefined();
	expect(document.body.dataset.hydration).toBe('document-nonce');
	delete document.body.dataset.hydration;
});

it('applyPartial rejects with the error fragment', async () => {
	const target = document.createElement('main');
	target.innerHTML = '<p>old</p>';
	document.body.append(target);
	const response = new Response('<div role="alert">boom</div>', {
		status: 500,
		headers: { 'Content-Type': 'text/html; charset=utf-8' },
	});

	const failure = await applyPartial(target, response).catch((error: unknown) => error);

	expect(failure).toBeInstanceOf(PartialResponseError);
	expect((failure as PartialResponseError).status).toBe(500);
	expect((failure as PartialResponseError).fragment?.querySelector('[role="alert"]')?.textContent).toBe('boom');
	expect(target.innerHTML).toBe('<p>old</p>');
});

it('rejects an error response that is not HTML without a fragment', async () => {
	const target = document.createElement('main');
	document.body.append(target);

	const failure = await applyPartial(target, Response.json({ error: 'Not Found' }, { status: 404 })).catch(
		(error: unknown) => error,
	);

	expect(failure).toMatchObject({ name: 'PartialResponseError', status: 404, fragment: undefined });
});

/** A lazy script of its own that records `name` on the root element when it runs. */
function lazyTrigger(triggerId: string, name: string, lazy: 'on:visible' | 'on:interaction') {
	const scripts = [asset(`document.documentElement.dataset.${name} = 'loaded';`, 'text/javascript')];
	const map = document.createElement('script');
	map.type = 'ecopages/global-injector-map';
	const rule: LazyTriggerRule =
		lazy === 'on:visible' ? { 'on:visible': { scripts } } : { 'on:interaction': { value: 'click', scripts } };
	map.textContent = buildGlobalInjectorMapScript([{ triggerId, rules: [rule] }]);
	const host = document.createElement('button');
	host.setAttribute('data-eco-trigger', triggerId);
	host.textContent = name;
	return { map, host };
}

function partialWith(trigger: ReturnType<typeof lazyTrigger>): string {
	return `<template data-eco-partial-dependencies>${trigger.map.outerHTML}</template>${trigger.host.outerHTML}`;
}

const partialMaps = () => document.querySelectorAll('script[data-eco-partial-map]');

function startInjector(): void {
	startGlobalInjector();
	cleanups.push(() => {
		stopGlobalInjector();
		partialMaps().forEach((map) => map.remove());
		document.head.querySelectorAll('script[data-eco-injected]').forEach((script) => script.remove());
		for (const name of Object.keys(document.documentElement.dataset)) {
			if (name.startsWith('lazy')) delete document.documentElement.dataset[name];
		}
	});
}

it('A lazy script of a Component only a partial renders loads', async () => {
	const container = document.createElement('main');
	document.body.append(container);
	startInjector();

	await applyPartial(container, partialWith(lazyTrigger('eco-trigger-partial', 'lazyPartial', 'on:visible')));

	await expect.poll(() => document.documentElement.dataset.lazyPartial).toBe('loaded');
});

it("A partial's triggers live beside the page's until the next navigation", async () => {
	const page = lazyTrigger('eco-trigger-page', 'lazyPage', 'on:interaction');
	const partial = lazyTrigger('eco-trigger-partial', 'lazyFragment', 'on:interaction');
	const container = document.createElement('main');
	document.body.append(page.map, page.host, container);
	startInjector();

	await applyPartial(container, partialWith(partial));
	await applyPartial(container, partialWith(partial));
	expect(partialMaps()).toHaveLength(1);

	page.host.click();
	container.querySelector('button')!.click();
	await expect.poll(() => document.documentElement.dataset.lazyPage).toBe('loaded');
	await expect.poll(() => document.documentElement.dataset.lazyFragment).toBe('loaded');

	document.dispatchEvent(new CustomEvent('eco:after-swap'));

	expect(partialMaps()).toHaveLength(0);
	expect(page.map.isConnected).toBe(true);
});

it('keeps the map of a partial that arrived before the injector started', async () => {
	const page = lazyTrigger('eco-trigger-page', 'lazyPage', 'on:interaction');
	const container = document.createElement('main');
	document.body.append(container);
	await applyPartial(container, partialWith(lazyTrigger('eco-trigger-early', 'lazyEarly', 'on:interaction')));
	document.body.append(page.map, page.host);

	startInjector();
	container.querySelector('button')!.click();

	await expect.poll(() => document.documentElement.dataset.lazyEarly).toBe('loaded');
});

it('adds no second copy of a trigger map the page already has', async () => {
	const page = lazyTrigger('eco-trigger-same', 'lazySame', 'on:interaction');
	const container = document.createElement('main');
	document.body.append(page.map, container);

	await applyPartial(container, partialWith(page));

	expect(partialMaps()).toHaveLength(0);
});

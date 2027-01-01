import { afterEach, describe, expect, it } from 'vitest';
import { buildGlobalInjectorMapScript } from '../eco/global-injector-map.ts';
import type { LazyTriggerRule } from '../types/contracts.ts';
import { startGlobalInjector, stopGlobalInjector } from './global-injector-runtime.ts';

/** A module of its own that records its name on the root element when it runs. */
function scriptUrl(name: string): string {
	return `data:text/javascript,document.documentElement.dataset.${name}='loaded'`;
}

function renderHost(rules: LazyTriggerRule[]): HTMLButtonElement {
	const map = document.createElement('script');
	map.type = 'ecopages/global-injector-map';
	map.textContent = buildGlobalInjectorMapScript([{ triggerId: 'eco-trigger-host', rules }]);
	const host = document.createElement('button');
	host.setAttribute('data-eco-trigger', 'eco-trigger-host');
	document.body.append(map, host);
	startGlobalInjector();
	return host;
}

const loaded = () => Object.keys(document.documentElement.dataset).filter((name) => name.startsWith('lazy'));

afterEach(() => {
	stopGlobalInjector();
	document.body.replaceChildren();
	document.head.querySelectorAll('script[data-eco-injected]').forEach((script) => script.remove());
	for (const name of loaded()) delete document.documentElement.dataset[name];
});

describe('two interaction triggers on one host', () => {
	it('loads only the script of the trigger that fired', async () => {
		const host = renderHost([
			{ 'on:interaction': { value: 'click', scripts: [scriptUrl('lazyClick')] } },
			{ 'on:interaction': { value: 'mouseenter', scripts: [scriptUrl('lazyHover')] } },
		]);

		host.dispatchEvent(new MouseEvent('mouseenter'));
		await expect.poll(loaded).toEqual(['lazyHover']);
		await expect.poll(() => host.getAttribute('data-loaded-scripts')).toBe(scriptUrl('lazyHover'));

		host.click();
		await expect.poll(loaded).toEqual(['lazyHover', 'lazyClick']);
	});

	it('loads both scripts when the two triggers share an event', async () => {
		const host = renderHost([
			{ 'on:interaction': { value: 'click', scripts: [scriptUrl('lazyFirst')] } },
			{ 'on:interaction': { value: 'click,focusin', scripts: [scriptUrl('lazySecond')] } },
		]);

		host.click();

		await expect.poll(loaded).toEqual(['lazyFirst', 'lazySecond']);
	});
});

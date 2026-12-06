import { afterEach, describe, expect, it } from 'vitest';
import { loadNavigationGlobalScripts } from './global-scripts.ts';

function parse(head: string): Document {
	return new DOMParser().parseFromString(`<html><head>${head}</head><body></body></html>`, 'text/html');
}

/** A module script that marks the body with `name` when it runs. */
function moduleScript(attributes: string, name: string): string {
	const body = `document.body.insertAdjacentHTML('beforeend', '<i data-ran="${name}"></i>')`;
	return `<script type="module" ${attributes} src="data:text/javascript,${encodeURIComponent(body)}"></script>`;
}

/** The names of the module scripts that ran, in order. */
function ranScripts(): string[] {
	return Array.from(document.body.querySelectorAll<HTMLElement>('[data-ran]'), (marker) => marker.dataset.ran ?? '');
}

describe('loadNavigationGlobalScripts', () => {
	afterEach(() => {
		document.head.replaceChildren();
		document.body.querySelectorAll('[data-ran]').forEach((marker) => marker.remove());
	});

	it('runs the global scripts of the incoming document and leaves its Component scripts for the head commit', async () => {
		const incoming = parse(
			`${moduleScript('data-eco-global-script data-eco-script-id="first"', 'first')}
			${moduleScript('data-eco-global-script data-eco-script-id="second"', 'second')}
			${moduleScript('data-eco-script-id="component"', 'component')}`,
		);

		await expect(loadNavigationGlobalScripts(incoming)).resolves.toBe(true);

		expect(ranScripts()).toEqual(['first', 'second']);
		expect(document.head.querySelector('script[data-eco-script-id="component"]')).toBeNull();
	});

	it('does not insert a global script the live head already holds', async () => {
		const live = document.createElement('script');
		live.setAttribute('data-eco-script-id', 'first');
		document.head.appendChild(live);
		const incoming = parse(moduleScript('data-eco-global-script data-eco-script-id="first"', 'again'));

		await expect(loadNavigationGlobalScripts(incoming)).resolves.toBe(true);

		expect(ranScripts()).toEqual([]);
		expect(document.head.querySelectorAll('script[data-eco-script-id="first"]')).toHaveLength(1);
	});

	it('makes a second navigation wait for a global script that is still loading', async () => {
		const incoming = parse(moduleScript('data-eco-global-script data-eco-script-id="first"', 'waited'));

		const first = loadNavigationGlobalScripts(incoming);
		await expect(loadNavigationGlobalScripts(incoming)).resolves.toBe(true);

		expect(ranScripts()).toEqual(['waited']);
		await first;
		expect(document.head.querySelectorAll('script[data-eco-script-id="first"]')).toHaveLength(1);
	});

	it('reports a global script that fails to load', async () => {
		const incoming = parse(
			'<script type="module" data-eco-global-script data-eco-script-id="missing" src="/__missing-global-script.js"></script>',
		);

		await expect(loadNavigationGlobalScripts(incoming)).resolves.toBe(false);

		expect(document.head.querySelector('script[data-eco-script-id="missing"]')).toBeNull();
		await expect(loadNavigationGlobalScripts(incoming)).resolves.toBe(false);
	});
});

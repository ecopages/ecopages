import { createElement, useEffect } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startGlobalInjector, stopGlobalInjector } from '../../../../core/src/client/global-injector-runtime.ts';
import { reportMissingLazyTriggers, reportReplacedLazyTriggers } from './browser/lazy-trigger-notice.ts';
import { liftLazyTriggers } from './browser/lazy-triggers.ts';
import { clearPageState, setPageState } from './browser/page-runtime.ts';

const SCRIPT = `data:text/javascript,${encodeURIComponent('document.documentElement.dataset.lazyScript = "loaded"')}`;
const MAP = JSON.stringify({ t: { 'on:interaction:click': { value: 'click', scripts: [SCRIPT] } } });
const map = `<script type="ecopages/global-injector-map">${MAP}</script>`;

let root: Root | undefined;

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));

afterEach(() => {
	root?.unmount();
	root = undefined;
	stopGlobalInjector();
	clearPageState();
	document.body.innerHTML = '';
	delete document.documentElement.dataset.lazyScript;
});

describe('the lazy trigger of an element React hydrates', () => {
	it('causes no mismatch, and loads the script after hydration', async () => {
		document.body.innerHTML = `${map}<div id="root"><button data-eco-trigger="t">go</button></div>`;
		const host = document.getElementById('root')!;
		const button = host.querySelector('button')!;
		startGlobalInjector();
		expect(button.hasAttribute('data-eco-bound')).toBe(true);

		const restore = liftLazyTriggers(host);
		const hydrated = vi.fn(restore);
		const App = () => {
			useEffect(hydrated, []);
			return createElement('button', null, 'go');
		};
		root = hydrateRoot(host, createElement(App));
		await vi.waitFor(() => expect(hydrated).toHaveBeenCalled());
		await vi.waitFor(() => expect(button.hasAttribute('data-eco-bound')).toBe(true));

		expect(host.querySelector('button')).toBe(button);
		expect(console.error).not.toHaveBeenCalled();
		button.click();
		await vi.waitFor(() => expect(document.documentElement.dataset.lazyScript).toBe('loaded'));
	});

	it('is reported when a mismatch made React create the element again', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		document.body.innerHTML = `${map}<div id="root"><button data-eco-trigger="t">server</button></div>`;
		const host = document.getElementById('root')!;
		const restore = liftLazyTriggers(host, reportReplacedLazyTriggers);
		const App = () => {
			useEffect(restore, []);
			return createElement('button', null, 'browser');
		};

		root = hydrateRoot(host, createElement(App), { onRecoverableError: () => {} });

		await vi.waitFor(() => expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(SCRIPT)));
		expect(host.textContent).toBe('browser');
	});

	it('stays on an element of another Integration, but not on an Island inside it', () => {
		document.body.innerHTML =
			'<eco-foreign-subtree><p data-eco-trigger="a"></p><div id="island"><i data-eco-trigger="b"></i></div></eco-foreign-subtree>';

		liftLazyTriggers(document.body);
		expect(document.querySelectorAll('[data-eco-trigger]')).toHaveLength(2);
		const restore = liftLazyTriggers(document.getElementById('island')!);
		expect(document.querySelectorAll('[data-eco-trigger]')).toHaveLength(1);
		restore();
		expect(document.querySelectorAll('[data-eco-trigger]')).toHaveLength(2);
	});
});

describe('reportMissingLazyTriggers', () => {
	it.each([
		{ rendered: '<button>go</button>', warnings: 1 },
		{ rendered: '<button data-eco-trigger="t">go</button>', warnings: 0 },
	])('warns $warnings times for $rendered', ({ rendered, warnings }) => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const server = new DOMParser().parseFromString(`${map}<button data-eco-trigger="t">go</button>`, 'text/html');
		setPageState({ module: '/page.js', props: {}, document: server });
		document.body.innerHTML = rendered;

		reportMissingLazyTriggers();

		expect(warn).toHaveBeenCalledTimes(warnings);
		if (warnings) expect(warn).toHaveBeenCalledWith(expect.stringContaining(SCRIPT));
	});
});

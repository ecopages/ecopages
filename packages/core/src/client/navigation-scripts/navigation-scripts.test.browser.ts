import { afterEach, describe, expect, it, vi } from 'vitest';
import { commitNavigationPage } from '../../router/client/navigation-pipeline.ts';
import { registerRerunScript } from '../../client.ts';
import { isNonExecutableHeadScript } from './classification.ts';
import { activateScriptsInOrder, collectBodyScripts } from './activation.ts';
import { collectRerunScripts, toRerunScriptActivation } from './rerun-queue.ts';
import { RERUN_SRC_ATTR } from './registry.ts';

describe('isNonExecutableHeadScript', () => {
	it('treats JSON-LD scripts as non-executable', () => {
		const script = document.createElement('script');
		script.type = 'application/ld+json';
		expect(isNonExecutableHeadScript(script)).toBe(true);
	});

	it('treats untyped scripts as executable', () => {
		const script = document.createElement('script');
		expect(isNonExecutableHeadScript(script)).toBe(false);
	});
});

describe('collectRerunScripts and script activations', () => {
	afterEach(() => {
		document.head.replaceChildren();
		document.body.replaceChildren();
	});

	it('runs a registered rerun callback on navigation instead of loading the package script again', async () => {
		const scriptId = 'acme-boot';
		const scriptPath = '/packages/core/src/client/navigation-scripts/classification.ts';
		const script = document.createElement('script');
		script.type = 'module';
		script.src = `${scriptPath}?acme-boot`;
		script.setAttribute('data-eco-rerun', '');
		script.setAttribute('data-eco-script-id', scriptId);
		const loaded = new Promise<void>((resolve, reject) => {
			script.addEventListener('load', () => resolve(), { once: true });
			script.addEventListener('error', () => reject(new Error(`Could not load ${script.src}`)), { once: true });
		});
		document.head.append(script);
		await loaded;

		const scriptRequests = () =>
			performance.getEntriesByType('resource').filter(({ name }) => {
				const url = new URL(name);
				return url.pathname === scriptPath && url.searchParams.has('acme-boot');
			});
		const initialRequests = scriptRequests().length;
		expect(initialRequests).toBeGreaterThan(0);
		const callback = vi.fn();
		const unregister = registerRerunScript(scriptId, callback);
		try {
			const incoming = new DOMParser().parseFromString(`<head>${script.outerHTML}</head>`, 'text/html');
			const result = await commitNavigationPage({
				url: new URL('/acme-next', location.href),
				direction: 'forward',
				newDocument: incoming,
				isStale: () => false,
				viewTransitionsEnabled: false,
				swap: () => document.body.replaceChildren(...incoming.body.childNodes),
			});

			expect(result).toBe('committed');
			expect(callback).toHaveBeenCalledOnce();
			expect(Array.from(document.head.querySelectorAll(`[data-eco-script-id="${scriptId}"]`))).toEqual([script]);
			expect(scriptRequests()).toHaveLength(initialRequests);
		} finally {
			unregister();
		}
	});

	it('replays registered rerun callbacks without duplicating script tags', async () => {
		const callback = vi.fn();
		const unregister = registerRerunScript('eco-test', callback);

		try {
			const incoming = new DOMParser().parseFromString(
				'<html><head><script data-eco-rerun data-eco-script-id="eco-test"></script></head><body></body></html>',
				'text/html',
			);
			await activateScriptsInOrder(collectRerunScripts(incoming).map(toRerunScriptActivation));

			expect(callback).toHaveBeenCalledOnce();
			expect(document.head.querySelector('script[data-eco-script-id="eco-test"]')).toBeNull();
		} finally {
			unregister();
		}
	});

	it('cache-busts external module rerun scripts', async () => {
		const html = '<html><head><script data-eco-rerun src="/app.js" type="module"></script></head></html>';
		const parsed = new DOMParser().parseFromString(html, 'text/html');
		const scripts = collectRerunScripts(parsed);

		await activateScriptsInOrder(scripts.map(toRerunScriptActivation));

		const inserted = document.head.querySelector(`script[${RERUN_SRC_ATTR}]`);
		expect(inserted?.getAttribute('src')).not.toBe('/app.js');
		expect(inserted?.getAttribute('src')).toMatch(/__eco_rerun=\d+/);
		expect(inserted?.getAttribute(RERUN_SRC_ATTR)).toBe('/app.js');
	});

	describe('an external module rerun script visited twice', () => {
		const html =
			'<html><head><script type="module" src="/assets/counter.js" data-eco-rerun data-eco-script-id="counter"></script></head></html>';
		const activateVisit = async () => {
			const incoming = new DOMParser().parseFromString(html, 'text/html');
			await activateScriptsInOrder(collectRerunScripts(incoming).map(toRerunScriptActivation));
		};
		const counterScripts = () => document.head.querySelectorAll('script[src*="/assets/counter.js"]');

		it('runs the registered callback each visit and keeps the first script element as it was', async () => {
			const callback = vi.fn();
			const unregister = registerRerunScript('counter', callback);

			try {
				await activateVisit();
				const firstSrc = counterScripts()[0]?.getAttribute('src');
				await activateVisit();

				expect(callback).toHaveBeenCalledTimes(2);
				expect(counterScripts()).toHaveLength(1);
				expect(counterScripts()[0]?.getAttribute('src')).toBe(firstSrc);
				expect(firstSrc).toBe('/assets/counter.js');
			} finally {
				unregister();
			}
		});

		it('replaces the script with a fresh URL each visit when no callback is registered for its id', async () => {
			await activateVisit();
			const firstSrc = counterScripts()[0]?.getAttribute('src');
			await activateVisit();

			expect(firstSrc).toMatch(/__eco_rerun=\d+/);
			expect(counterScripts()).toHaveLength(1);
			expect(counterScripts()[0]?.getAttribute('src')).toMatch(/__eco_rerun=\d+/);
			expect(counterScripts()[0]?.getAttribute('src')).not.toBe(firstSrc);
		});
	});

	it('runs a body script again with the CSP nonce the browser hides from its attribute', () => {
		const script = document.createElement('script');
		script.setAttribute('nonce', '');
		script.nonce = 'YWJj';
		document.body.append(script);

		const [activation] = collectBodyScripts();
		script.remove();

		expect(Object.fromEntries(activation!.attributes)).toEqual({ nonce: 'YWJj' });
	});

	it('appends a unique nonce on each module rerun url', () => {
		const incoming = new DOMParser().parseFromString(
			'<html><head><script data-eco-rerun src="/app.js" type="module"></script></head></html>',
			'text/html',
		);
		const [script] = collectRerunScripts(incoming);
		const first = toRerunScriptActivation(script!).attributes;
		const second = toRerunScriptActivation(script!).attributes;
		expect(Array.from(first).find(([name]) => name === 'src')?.[1]).not.toBe(
			Array.from(second).find(([name]) => name === 'src')?.[1],
		);
	});

	it('replaces rerun scripts by their original relative src across different base urls', () => {
		const liveBase = document.createElement('base');
		liveBase.href = 'https://example.test/static/';
		document.head.appendChild(liveBase);

		const existing = document.createElement('script');
		existing.setAttribute('data-eco-rerun', '');
		existing.setAttribute(RERUN_SRC_ATTR, 'app.js');
		existing.setAttribute('src', 'https://example.test/static/app.js?__eco_rerun=old');
		existing.type = 'module';
		document.head.appendChild(existing);

		const incoming = new DOMParser().parseFromString(
			'<html><head><base href="https://example.test/docs/guide/"><script data-eco-rerun src="app.js" type="module"></script></head></html>',
			'text/html',
		);
		const [script] = collectRerunScripts(incoming);
		const activation = toRerunScriptActivation(script!);
		const replacement = document.createElement('script');
		for (const [name, value] of activation.attributes) replacement.setAttribute(name, value);
		activation.insert(replacement);

		expect(existing.isConnected).toBe(false);
		expect(document.head.querySelectorAll('script[data-eco-rerun]')).toHaveLength(1);
		expect(replacement.getAttribute(RERUN_SRC_ATTR)).toBe('app.js');
		expect(replacement.getAttribute('src')).toMatch(
			/^https:\/\/example\.test\/docs\/guide\/app\.js\?__eco_rerun=\d+$/,
		);
	});
});

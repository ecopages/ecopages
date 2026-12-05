import { afterEach, describe, expect, it } from 'vitest';
import { stopGlobalInjector } from './global-injector-runtime.ts';

const bootstrapUrl = new URL('./global-injector-bootstrap.ts', import.meta.url).href;
let imports = 0;

/** Evaluates the bootstrap again, as a document that links it would. */
function runBootstrap(): Promise<unknown> {
	imports += 1;
	return import(/* @vite-ignore */ `${bootstrapUrl}?run=${imports}`);
}

function addTriggerMap(id: string): HTMLScriptElement {
	const script = document.createElement('script');
	script.type = 'ecopages/global-injector-map';
	script.id = id;
	script.textContent = '{}';
	document.head.append(script);
	return script;
}

afterEach(() => {
	stopGlobalInjector();
	document.head.querySelectorAll('script[type="ecopages/global-injector-map"]').forEach((script) => script.remove());
});

describe('global injector bootstrap', () => {
	it('leaves no property on the window', async () => {
		await runBootstrap();

		expect(Object.getOwnPropertyNames(window).filter((name) => name.includes('lobalInjector'))).toEqual([]);
	});

	it('keeps only the latest trigger map when it loads', async () => {
		addTriggerMap('first');
		addTriggerMap('second');

		await runBootstrap();

		expect(
			Array.from(document.querySelectorAll('script[type="ecopages/global-injector-map"]')).map((s) => s.id),
		).toEqual(['second']);
	});

	it('prunes the maps a navigation left behind when the document swaps', async () => {
		addTriggerMap('current');
		await runBootstrap();
		addTriggerMap('next');

		document.dispatchEvent(new Event('eco:after-swap'));

		expect(
			Array.from(document.querySelectorAll('script[type="ecopages/global-injector-map"]')).map((s) => s.id),
		).toEqual(['next']);
	});

	it('cleans the previous run up before it starts again, and stops listening after cleanup', async () => {
		addTriggerMap('first');
		await runBootstrap();
		await runBootstrap();
		stopGlobalInjector();
		addTriggerMap('late');
		addTriggerMap('later');

		document.dispatchEvent(new Event('eco:after-swap'));

		expect(document.querySelectorAll('script[type="ecopages/global-injector-map"]')).toHaveLength(3);
	});
});

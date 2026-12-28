import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createElement, useEffect, useLayoutEffect, useState, type ElementType, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { eco } from '@ecopages/core';
import { registerIslandAdapter } from '@ecopages/core/internal/client';
import { startPageHydration, type PageHydrationOptions } from './browser/page-hydration.ts';
import { hydrateIslandHosts } from './browser/island-hydration.ts';
import { foreignBoundary } from './browser/foreign-boundary.ts';
import { getForeignSubtreeKey, renderForeignSubtreeBoundary } from './foreign-subtree.ts';

import type { IslandHydrationRuntime } from './browser/island-runtime.ts';
import { cleanupPageRoot, clearPageState, setPageState } from './browser/page-runtime.ts';

/** A Lit Component as the browser sees it: its render returns a Lit `TemplateResult`, which React cannot render. */
const LitCounter = eco.component<{ count: number }, unknown>({
	identity: { id: 'lit-counter', file: 'src/components/lit-counter.lit.tsx', integration: 'lit' },
	render: ({ count }) => ({ _$litType$: 1, strings: ['<lit-counter count="', '"></lit-counter>'], values: [count] }),
});

/** What the build gives a React module that imports the Lit Component. */
const LitCounterBoundary = foreignBoundary(LitCounter);

const SERVER_LIT_COUNTER = renderForeignSubtreeBoundary(
	getForeignSubtreeKey(LitCounter, { count: 1 }),
	'<!--lit-part--><lit-counter count="1"><template shadowrootmode="open"><span data-lit-value>1</span></template></lit-counter><!--/lit-part-->',
);

let islandRuntimeState: IslandHydrationRuntime | undefined;

/**
 * The React runtime a generated entry passes to the bootstraps.
 *
 * @remarks
 * Records uncaught errors that no bootstrap handler takes, which React would otherwise report globally.
 */
function createReactRuntime(errors: unknown[]) {
	return {
		hydrateRoot: (target: HTMLElement, tree: unknown, options?: Parameters<typeof hydrateRoot>[2]) => {
			const root = hydrateRoot(target, tree as ReactNode, {
				onUncaughtError: (error) => errors.push(error),
				...options,
			});
			return { render: (nextTree: unknown) => root.render(nextTree as ReactNode), unmount: () => root.unmount() };
		},
		createElement: createElement as (...args: unknown[]) => unknown,
		useEffect,
		useLayoutEffect,
	};
}

function ReactPage() {
	const [clicks, setClicks] = useState(0);
	useEffect(() => {
		document.body.dataset.hydrated = 'true';
	}, []);
	return createElement(
		'main',
		null,
		createElement('button', { type: 'button', onClick: () => setClicks(clicks + 1) }, String(clicks)),
		createElement(LitCounterBoundary as ElementType, { count: 1 }),
	);
}

function createPageOptions(errors: unknown[]): PageHydrationOptions {
	const options = {
		pageModuleUrl: '/assets/page.js',
		Page: ReactPage,
		runtime: createReactRuntime(errors),
		createTree: (Component: unknown, { props }: { props: Record<string, unknown> }) =>
			createElement(Component as ElementType, props),
		hasRouter: false,
		isMdx: false,
		hmr: { importPath: '/assets/page.js' },
	};
	return options;
}

function trackErrors() {
	const errors: unknown[] = [];
	vi.spyOn(console, 'error').mockImplementation((...args) => errors.push(args));
	vi.spyOn(console, 'warn').mockImplementation((...args) => errors.push(args));
	vi.spyOn(globalThis, 'reportError').mockImplementation((error) => errors.push(error));
	return errors;
}

afterEach(() => {
	islandRuntimeState?.islands?.dispose();
	islandRuntimeState = undefined;
	cleanupPageRoot();
	clearPageState();
	document.body.innerHTML = '';
	delete document.body.dataset.hydrated;
	document.querySelectorAll('script[data-eco-script-id]').forEach((node) => node.remove());
});

describe('Foreign Subtree in a hydrated React tree', () => {
	it('A hydrated React Page renders a foreign Lit Component', async () => {
		const errors = trackErrors();
		const script = document.createElement('script');
		script.setAttribute('data-eco-script-id', 'ecopages-react-page');
		document.head.appendChild(script);
		document.body.setHTMLUnsafe(`<main><button type="button">0</button>${SERVER_LIT_COUNTER}</main>`);
		const litCounter = document.querySelector('lit-counter')!;
		const button = document.querySelector('button')!;

		startPageHydration(createPageOptions(errors));
		await vi.waitFor(() => expect(document.body.dataset.hydrated).toBe('true'));
		button.click();

		await vi.waitFor(() => expect(button.textContent).toBe('1'));
		expect(button.isConnected).toBe(true);
		expect(document.querySelector('lit-counter')).toBe(litCounter);
		expect(litCounter.shadowRoot?.textContent).toBe('1');
		expect(errors).toEqual([]);
	});

	it('A hydrated React Island renders a foreign Lit Component', async () => {
		const errors = trackErrors();
		document.body.setHTMLUnsafe(
			`<eco-island style="display:contents" data-eco-island="" data-eco-component-key="island" data-eco-island-module="/assets/island.js" data-eco-props="e30="><section><button type="button">0</button>${SERVER_LIT_COUNTER}</section></eco-island>`,
		);
		const litCounter = document.querySelector('lit-counter')!;
		const host = document.querySelector('eco-island')!;
		const button = document.querySelector('button')!;
		const Island = () => {
			const [clicks, setClicks] = useState(0);
			return createElement(
				'section',
				null,
				createElement('button', { type: 'button', onClick: () => setClicks(clicks + 1) }, String(clicks)),
				createElement(LitCounterBoundary as ElementType, { count: 1 }),
			);
		};
		islandRuntimeState = { hosts: new WeakMap(), islandComponents: {} };

		await hydrateIslandHosts({
			runtime: createReactRuntime(errors),
			importModule: async () => ({ default: Island }),
			runtimeState: islandRuntimeState,
		});
		await vi.waitFor(() => expect(host.getAttribute('data-eco-hydrated')).toBe('true'));
		button.click();

		await vi.waitFor(() => expect(button.textContent).toBe('1'));
		expect(document.querySelector('lit-counter')).toBe(litCounter);
		expect(litCounter.shadowRoot?.textContent).toBe('1');
		expect(errors).toEqual([]);
	});

	it('A client navigation renders a foreign Lit Component from the fetched document', () => {
		const errors = trackErrors();
		const key = getForeignSubtreeKey(LitCounter, { count: 1 });
		const fetched = new DOMParser().parseFromString(
			`<main>${renderForeignSubtreeBoundary(key, '<lit-counter count="1"><template shadowrootmode="open"><span>1</span></template></lit-counter>')}</main>`,
			'text/html',
		);
		setPageState({
			module: '/assets/next.js',
			props: {},
			document: fetched,
		});
		document.body.innerHTML = renderForeignSubtreeBoundary(key, '<lit-counter count="stale"></lit-counter>');
		const container = document.createElement('div');
		document.body.append(container);
		const root = createRoot(container);

		flushSync(() => root.render(createElement(ReactPage)));
		const litCounter = container.querySelector(`[data-eco-foreign-key="${key}"] > lit-counter`);
		flushSync(() => container.querySelector('button')!.click());

		expect(container.querySelector('button')?.textContent).toBe('1');
		expect(litCounter?.getAttribute('count')).toBe('1');
		expect(litCounter?.shadowRoot?.textContent).toBe('1');
		expect(litCounter?.querySelector('template')).toBeNull();
		expect(container.querySelector('lit-counter')).toBe(litCounter);
		expect(errors).toEqual([]);
		root.unmount();
	});

	it.each([
		{
			content: 'an island',
			island: '<eco-island data-eco-island data-eco-island-module="/like.js"></eco-island>',
			runs: 1,
		},
		{ content: 'no island', island: '', runs: 0 },
	])('A boundary filled in the browser with $content mounts $runs Island Hosts', async ({ island, runs }) => {
		const key = getForeignSubtreeKey(LitCounter, { count: 1 });
		const fetched = new DOMParser().parseFromString(
			`<main>${renderForeignSubtreeBoundary(key, `<lit-counter></lit-counter>${island}`)}</main>`,
			'text/html',
		);
		setPageState({ module: '/assets/next.js', props: {}, document: fetched });
		const mounted: HTMLElement[] = [];
		const adapter = registerIslandAdapter({
			selector: '[data-eco-island-module]',
			mount: async (hosts) => void mounted.push(...hosts),
			unmount: () => {},
		});
		onTestFinished(adapter.dispose);
		const container = document.createElement('div');
		document.body.append(container);
		const root = createRoot(container);

		flushSync(() => root.render(createElement(ReactPage)));

		expect(container.querySelector('lit-counter')).not.toBeNull();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(mounted).toEqual(runs ? [container.querySelector('eco-island')] : []);
		root.unmount();
	});

	it('A boundary with no server HTML stays empty and warns once, naming the Component file', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const Lonely = eco.component<{ count: number }, unknown>({
			identity: { id: 'lonely-counter', file: 'src/components/lonely-counter.lit.tsx', integration: 'lit' },
			render: () => null,
		});
		const LonelyBoundary = foreignBoundary(Lonely);
		const container = document.createElement('div');
		document.body.append(container);
		const root = createRoot(container);

		flushSync(() => root.render(createElement(LonelyBoundary as ElementType, { count: 7 })));
		flushSync(() => root.render(createElement(LonelyBoundary as ElementType, { count: 7 })));
		root.unmount();
		const root2 = createRoot(container);
		flushSync(() => root2.render(createElement(LonelyBoundary as ElementType, { count: 7 })));

		expect(container.querySelector('eco-foreign-subtree')?.childNodes.length).toBe(0);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(String(warn.mock.calls[0]?.[0])).toContain('src/components/lonely-counter.lit.tsx');
		root2.unmount();
	});
});

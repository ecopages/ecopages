import { getRegisteredRerunScript } from '@ecopages/core/client';
import { delegateEvents, getNextElement, runHydrationEvents } from '@solidjs/web';
import { afterEach, beforeEach, expect, inject, it, vi } from 'vitest';
import {
	FAILED_LOAD_ATTRIBUTE,
	HYDRATED_ATTRIBUTE,
	LATE_ROOT_MODULE_ATTRIBUTE,
	LATE_ROOT_TRIGGER_ATTRIBUTE,
	renderRootElement,
	ROOT_MODULE_ATTRIBUTE,
} from '../root/root-element.ts';
import { BOOTSTRAP_SCRIPT_ID } from '../solid.constants.ts';

declare module 'vitest' {
	interface ProvidedContext {
		/** The content of the script Solid records early events with. */
		solidHydrationScript: string;
	}
}

type Recorder = { events: unknown[] | null };
const scope = globalThis as unknown as { _$HY?: Recorder; testComponents?: Record<string, unknown> };

const clicks: string[] = [];
let failures = 0;
const modules: string[] = [];
const stops: (() => void)[] = [];

/** A module whose component claims its button as compiled Solid code does, and fails `failures` times first. */
function createModule(name: string): string {
	const component = Object.assign(
		() => {
			if (failures > 0) {
				failures--;
				throw new Error('offline');
			}
			const button = getNextElement() as HTMLElement & { _$$click?: () => void };
			button._$$click = () => void clicks.push(name);
			delegateEvents(['click']);
			runHydrationEvents();
			return button;
		},
		{ config: { identity: { id: name } } },
	);
	(scope.testComponents ??= {})[name] = component;
	const url = URL.createObjectURL(
		new Blob([`export const component = globalThis.testComponents[${JSON.stringify(name)}];`], {
			type: 'text/javascript',
		}),
	);
	modules.push(url);
	return url;
}

function createRoot(name: string, trigger?: object): string {
	const { open, close } = renderRootElement(
		{ kind: 'component', moduleUrl: createModule(name), componentId: name, renderId: name, payload: { props: {} } },
		{ trigger },
	);
	return `${open}<button _hk="${name}0" id="${name}">${name}</button>${close}`;
}

const click = (id: string) => document.getElementById(id)!.click();
const hostOf = (id: string) => document.getElementById(id)!.parentElement!;
const isHydrated = (id: string) => hostOf(id).hasAttribute(HYDRATED_ATTRIBUTE);

/** What core does with a root whose trigger fired, before it hydrates it. */
function markLoading(id: string): HTMLElement {
	const host = hostOf(id);
	host.setAttribute(ROOT_MODULE_ATTRIBUTE, host.getAttribute(LATE_ROOT_MODULE_ATTRIBUTE)!);
	host.removeAttribute(LATE_ROOT_MODULE_ATTRIBUTE);
	return host;
}

beforeEach(() => {
	const script = document.createElement('script');
	script.textContent = inject('solidHydrationScript');
	document.head.append(script);
	script.remove();
});

afterEach(() => {
	for (const stop of stops.splice(0)) stop();
	for (const url of modules.splice(0)) URL.revokeObjectURL(url);
	document.body.replaceChildren();
	delete scope._$HY;
	clicks.length = 0;
});

it('keeps and replays the early clicks of waiting roots with the script and hydration of Solid', async () => {
	const onKey = { 'on:interaction': 'keydown' };
	document.body.innerHTML = createRoot('loading', onKey) + createRoot('waiting', onKey) + createRoot('direct');
	click('loading');
	click('waiting');
	click('direct');
	const { hydrateSolidRoots } = await import('./hydrate-solid-roots.ts');
	const hydrateLate = hydrateSolidRoots();
	stops.push(hydrateLate.dispose);
	markLoading('loading');

	await vi.waitFor(() => expect(clicks).toEqual(['direct']));
	await vi.waitFor(() => expect(scope._$HY!.events).toBeNull());

	await hydrateLate(markLoading('waiting'));
	await vi.waitFor(() => expect(clicks).toEqual(['direct', 'waiting']));
	expect(isHydrated('loading')).toBe(false);
});

it('keeps the clicks made on the roots a client navigation brings, and none on a root it kept', async () => {
	document.body.innerHTML = `${createRoot('first')}<main></main>`;
	const { hydrateSolidRoots } = await import('./hydrate-solid-roots.ts');
	stops.push(hydrateSolidRoots().dispose);
	click('first');
	await vi.waitFor(() => expect(isHydrated('first')).toBe(true));
	click('first');
	await vi.waitFor(() => expect(scope._$HY!.events).toBeNull());
	clicks.length = 0;

	document.querySelector('main')!.innerHTML = createRoot('second');
	document.dispatchEvent(new CustomEvent('eco:after-swap'));
	click('second');
	click('first');
	expect(clicks).toEqual(['first']);
	getRegisteredRerunScript(BOOTSTRAP_SCRIPT_ID)!();

	await vi.waitFor(() => expect(clicks).toEqual(['first', 'second']));
	await vi.waitFor(() => expect(scope._$HY!.events).toBeNull());
	click('second');
	expect(clicks).toEqual(['first', 'second', 'second']);
});

it('runs a click once when the load it started failed and the next click loads the root', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	document.body.innerHTML =
		createRoot('before', { 'on:interaction': 'keydown' }) + createRoot('after', { 'on:interaction': 'click' });
	for (const host of document.querySelectorAll(`[${LATE_ROOT_TRIGGER_ATTRIBUTE}]`)) {
		expect(host.hasAttribute(LATE_ROOT_MODULE_ATTRIBUTE)).toBe(true);
	}
	failures = 1;
	click('before');

	await import('./late-bootstrap.ts');
	await vi.waitFor(() => expect(hostOf('before').hasAttribute(FAILED_LOAD_ATTRIBUTE)).toBe(true));
	click('before');
	await vi.waitFor(() => expect(clicks).toEqual(['before']));

	failures = 1;
	click('after');
	await vi.waitFor(() => expect(hostOf('after').hasAttribute(FAILED_LOAD_ATTRIBUTE)).toBe(true));
	click('after');

	await vi.waitFor(() => expect(clicks).toEqual(['before', 'after']));
	await new Promise(requestAnimationFrame);
	expect(clicks).toEqual(['before', 'after']);
});

it('leaves a waiting root to its trigger when only a root inside it was used', async () => {
	document.body.innerHTML =
		createRoot('used', { 'on:interaction': 'keydown' }) + createRoot('outer', { 'on:interaction': 'keydown' });
	hostOf('outer').insertAdjacentHTML('beforeend', createRoot('inner'));
	click('inner');
	click('used');

	await import('./development-late-bootstrap.ts');

	await vi.waitFor(() => expect(hostOf('used').hasAttribute(LATE_ROOT_MODULE_ATTRIBUTE)).toBe(false));
	expect(hostOf('outer').hasAttribute(LATE_ROOT_MODULE_ATTRIBUTE)).toBe(true);
});

it('loads the modules of lazy the server listed for a root, and drops them once it hydrated', async () => {
	const { forgetHydrationData, loadLazyModules } = await import('../solid-internals/hydration-state.ts');
	const state = scope._$HY as unknown as {
		r: Record<string, unknown>;
		modules?: Record<string, { component?: unknown }>;
	};
	const url = createModule('panel');
	state.r['a-_assets'] = { 'a-0': url };
	state.r['a-1_assets'] = { 'a-10': url };
	state.r['b-_assets'] = { 'b-0': url };

	await loadLazyModules('a-');

	expect(Object.keys(state.modules!).toSorted()).toEqual(['a-0', 'a-10']);
	expect(state.modules!['a-0']!.component).toBe(scope.testComponents!.panel);
	forgetHydrationData('a-');
	await expect.poll(() => Object.keys(state.modules!)).toEqual([]);
	expect(Object.keys(state.r)).toEqual(['b-_assets']);
});

it('fails when a listed module does not load', async () => {
	const { loadLazyModules } = await import('../solid-internals/hydration-state.ts');
	(scope._$HY as unknown as { r: Record<string, unknown> }).r['a-_assets'] = { 'a-0': '/missing-panel.js' };

	await expect(loadLazyModules('a-')).rejects.toThrow();
});

it('hydrates a Page root whose config declares config.layout (MDX page shape)', async () => {
	const layoutComponent = (props: { children?: unknown }) => {
		const main = getNextElement() as HTMLElement;
		void props.children;
		return main;
	};
	const pageComponent = Object.assign(
		() => {
			const button = getNextElement() as HTMLElement & { _$$click?: () => void };
			button._$$click = () => void clicks.push('mdx-page');
			delegateEvents(['click']);
			runHydrationEvents();
			return button;
		},
		{ config: { identity: { id: 'mdx-page' }, layout: layoutComponent } },
	);
	(scope.testComponents ??= {})['mdx-page'] = pageComponent;
	const url = URL.createObjectURL(
		new Blob([`export default globalThis.testComponents['mdx-page'];`], { type: 'text/javascript' }),
	);
	modules.push(url);
	const { open, close } = renderRootElement({
		kind: 'page',
		moduleUrl: url,
		componentId: 'mdx-page',
		renderId: 'mdx-',
		payload: { props: {}, layouts: [{}] },
	});
	document.body.innerHTML = `${open}<main _hk="mdx-0"><button _hk="mdx-1" id="mdx-btn">Go</button></main>${close}`;

	const { hydrateSolidRoots } = await import('./hydrate-solid-roots.ts');
	hydrateSolidRoots();
	await vi.waitFor(() =>
		expect(document.querySelector('eco-solid-root')!.hasAttribute(HYDRATED_ATTRIBUTE)).toBe(true),
	);

	document.getElementById('mdx-btn')!.click();
	expect(clicks).toEqual(['mdx-page']);
});

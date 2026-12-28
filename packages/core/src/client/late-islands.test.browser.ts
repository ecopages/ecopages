import { afterEach, expect, it, vi } from 'vitest';
import {
	EARLY_CLICK_RECORDER,
	EARLY_CLICKS_ATTRIBUTE,
	recordEarlyEvents,
	replayEarlyEvents,
	takeEarlyEvents,
} from './early-events.ts';
import { type LateIslandsOptions, startLateIslands } from './late-islands.ts';

const LATE = 'data-late';
const READY = 'data-ready';
const stops: (() => void)[] = [];

afterEach(() => {
	for (const stop of stops.splice(0)) stop();
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

let started = 0;

/** Starts one island with a button that counts its clicks. */
function start(
	trigger: object,
	options: Pick<LateIslandsOptions, 'loadHydration' | 'wasUsed' | 'recordWhileLoading' | 'onLoadFailed'>,
	parent = document.body,
) {
	const host = document.createElement('div');
	host.setAttribute(LATE, '/island.js');
	host.setAttribute('data-trigger', JSON.stringify(trigger));
	const button = document.createElement('button');
	const onClick = vi.fn();
	button.addEventListener('click', onClick);
	host.append(button);
	parent.append(host);
	stops.push(
		startLateIslands({
			scriptId: `late-islands-${++started}`,
			lateModuleAttribute: LATE,
			triggerAttribute: 'data-trigger',
			moduleAttribute: READY,
			...options,
		}),
	);
	return { host, button, onClick };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

it('keeps a waiting lazy island interactive after its parent hides and shows it again', async () => {
	const hydrateHost = vi.fn(async () => {});
	const owner = document.createElement('section');
	owner.setAttribute('data-eco-island', '');
	document.body.append(owner);
	const { host, button } = start({ 'on:interaction': 'click' }, { loadHydration: async () => hydrateHost }, owner);

	host.remove();
	await Promise.resolve();
	owner.append(host);
	await Promise.resolve();
	button.click();

	await vi.waitFor(() => expect(hydrateHost).toHaveBeenCalledExactlyOnceWith(host));
});

it('releases the click listener when a top-level waiting island is discarded', async () => {
	const loadHydration = vi.fn(async () => async () => {});
	const { host, button, onClick } = start({ 'on:interaction': 'click' }, { loadHydration });

	host.remove();
	await Promise.resolve();
	button.click();

	expect(onClick).toHaveBeenCalledTimes(1);
	expect(loadHydration).not.toHaveBeenCalled();
});

it('tries a failed load again on the next click, and not by itself', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const hydrateHost = vi.fn(async () => {});
	const loadHydration = vi.fn(async () => hydrateHost).mockRejectedValueOnce(new Error('offline'));
	const { host, button, onClick } = start({ 'on:interaction': 'click' }, { loadHydration });

	button.click();
	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(1));
	await settle();
	expect(loadHydration).toHaveBeenCalledTimes(1);
	expect(host.getAttribute(LATE)).toBe('/island.js');
	expect(host.hasAttribute(READY)).toBe(false);

	button.click();
	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(2));
	expect(hydrateHost).toHaveBeenCalledExactlyOnceWith(host);
	expect(host.getAttribute(READY)).toBe('/island.js');
	expect(host.hasAttribute(LATE)).toBe(false);
});

it('reports a failed load once the click held for it is replayed', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const loadHydration = vi.fn(async () => async () => {}).mockRejectedValueOnce(new Error('offline'));
	const calls: string[] = [];
	const onLoadFailed = vi.fn(() => void calls.push('failed'));
	const { host, button } = start({ 'on:interaction': 'click' }, { loadHydration, onLoadFailed });
	button.addEventListener('click', () => calls.push('click'));

	button.click();

	await vi.waitFor(() => expect(onLoadFailed).toHaveBeenCalledExactlyOnceWith(host));
	expect(calls).toEqual(['click', 'failed']);
});

it('hydrates nothing for a host that leaves the page while its code loads, and leaves it as it was', async () => {
	const load = Promise.withResolvers<() => Promise<void>>();
	const hydrateHost = vi.fn(async () => {});
	const loadHydration = vi.fn(() => load.promise);
	const { host, button } = start({ 'on:interaction': 'click' }, { loadHydration });
	button.click();
	await vi.waitFor(() => expect(loadHydration).toHaveBeenCalled());

	host.remove();
	load.resolve(hydrateHost);
	await settle();

	expect(hydrateHost).not.toHaveBeenCalled();
	expect(host.getAttribute(LATE)).toBe('/island.js');
	expect(host.hasAttribute(READY)).toBe(false);
});

it('starts a host that was used before at once, also in a busy browser, and keeps the clicks made while it loads', async () => {
	vi.spyOn(window, 'requestIdleCallback').mockReturnValue(1);
	const load = Promise.withResolvers<() => Promise<void>>();
	const loadHydration = vi.fn(() => load.promise);
	const { button, onClick } = start({ 'on:interaction': 'keydown' }, { loadHydration, wasUsed: () => true });
	await vi.waitFor(() => expect(loadHydration).toHaveBeenCalled());

	button.click();
	await settle();
	expect(onClick).not.toHaveBeenCalled();
	load.resolve(async () => {});

	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(1));
});

it('leaves the clicks and the events of its trigger on a used host to the Integration, so they run in order', async () => {
	const script = document.createElement('script');
	script.textContent = EARLY_CLICK_RECORDER;
	document.head.append(script);
	const load = Promise.withResolvers<(host: HTMLElement) => Promise<void>>();
	const answered: string[] = [];
	const { host } = start(
		{ 'on:interaction': 'keydown, input' },
		{
			loadHydration: () => load.promise,
			recordWhileLoading: recordEarlyEvents,
			wasUsed: (used) => {
				used.setAttribute(EARLY_CLICKS_ATTRIBUTE, '');
				const first = used.querySelector('button')!;
				first.id = 'before';
				first.click();
				return true;
			},
		},
	);
	host.insertAdjacentHTML('beforeend', '<label>name<input id="typed"></label><button id="while loading"></button>');
	const field = host.querySelector('input')!;
	field.dispatchEvent(new InputEvent('input', { data: 's', bubbles: true }));
	host.querySelector<HTMLElement>('[id="while loading"]')!.click();
	field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

	load.resolve(async (ready) => {
		const answer = (event: Event) => {
			const { data, key } = event as InputEvent & KeyboardEvent;
			answered.push([(event.target as Element).id, data ?? key].filter(Boolean).join(' '));
		};
		for (const type of ['click', 'input', 'keydown']) ready.addEventListener(type, answer, { capture: true });
		await replayEarlyEvents(ready, takeEarlyEvents(ready), 'x-foreign');
		field.dispatchEvent(new InputEvent('input', { data: 'h', bubbles: true }));
	});

	await vi.waitFor(() => expect(answered).toEqual(['before', 'typed s', 'while loading', 'typed Escape', 'typed h']));
});

it('holds a submit on a used host until it is ready, and submits once with the same button', async () => {
	const load = Promise.withResolvers<() => Promise<void>>();
	const { host } = start(
		{ 'on:interaction': 'keydown' },
		{ loadHydration: () => load.promise, recordWhileLoading: () => {}, wasUsed: () => true },
	);
	host.insertAdjacentHTML('beforeend', '<form><button name="pay">pay</button></form>');
	const submitted: unknown[] = [];
	host.querySelector('form')!.addEventListener('submit', (event) => {
		event.preventDefault();
		submitted.push(event.submitter);
	});
	const pay = host.querySelector<HTMLButtonElement>('[name=pay]')!;

	pay.click();
	await settle();
	expect(submitted).toEqual([]);
	load.resolve(async () => {});

	await vi.waitFor(() => expect(submitted).toEqual([pay]));
	pay.click();
	expect(submitted).toEqual([pay, pay]);
});

it('submits a held form when the island fails to load, and lets the next click try again', async () => {
	const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const load = Promise.withResolvers<() => Promise<void>>();
	const loadHydration = vi.fn(() => load.promise);
	const { host, button } = start(
		{ 'on:interaction': 'keydown' },
		{ loadHydration, recordWhileLoading: () => {}, wasUsed: () => true },
	);
	host.insertAdjacentHTML('beforeend', '<form><button name="pay">pay</button></form>');
	const onSubmit = vi.fn((event: Event) => event.preventDefault());
	host.querySelector('form')!.addEventListener('submit', onSubmit);
	host.querySelector<HTMLButtonElement>('[name=pay]')!.click();

	load.reject(new Error('offline'));

	await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
	expect(report).toHaveBeenCalledTimes(1);
	await settle();
	expect(loadHydration).toHaveBeenCalledTimes(1);
	button.click();
	await vi.waitFor(() => expect(loadHydration).toHaveBeenCalledTimes(2));
});

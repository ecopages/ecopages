import {
	EARLY_CLICK_RECORDER,
	EARLY_CLICKS_ATTRIBUTE,
	replayEarlyEvents,
	takeEarlyEvents,
} from '../../../../../core/src/client/early-events.ts';
import { getRegisteredRerunScript } from '../../../../../core/src/client/navigation-scripts/registry.ts';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { hydrateRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import {
	ISLAND_MODULE_ATTRIBUTE,
	LATE_ISLAND_BOOTSTRAP_SCRIPT_ID,
	LATE_ISLAND_MODULE_ATTRIBUTE,
	LATE_ISLAND_TRIGGER_ATTRIBUTE,
} from '../../bundling/bootstrap-package-paths.ts';
import { FOREIGN_SUBTREE_TAG } from '../foreign-subtree.ts';
import './late-island-bootstrap.ts';

const { hydrateIslandHost } = vi.hoisted(() => ({ hydrateIslandHost: vi.fn<(host: HTMLElement) => Promise<void>>() }));
vi.mock('./island-bootstrap.ts', () => ({ hydrateIslandHost }));

const navigate = () => getRegisteredRerunScript(LATE_ISLAND_BOOTSTRAP_SCRIPT_ID)?.();

function addHost(trigger: object): HTMLElement {
	const host = document.createElement('eco-island');
	host.style.display = 'contents';
	host.setAttribute(LATE_ISLAND_MODULE_ATTRIBUTE, '/island.js');
	host.setAttribute(LATE_ISLAND_TRIGGER_ATTRIBUTE, JSON.stringify(trigger));
	host.innerHTML = '<button type="button">0</button>';
	document.body.append(host);
	return host;
}

beforeEach(() => {
	hydrateIslandHost.mockReset().mockResolvedValue();
});

afterEach(() => {
	document.body.replaceChildren();
	navigate();
});

it('sees an island come into view whose content a navigation replaced', async () => {
	const space = document.createElement('div');
	space.style.height = '5000px';
	document.body.append(space);
	const host = addHost({ 'on:visible': true });
	navigate();
	host.innerHTML = '<button type="button">1</button>';
	navigate();

	host.firstElementChild!.scrollIntoView();

	await vi.waitFor(() => expect(hydrateIslandHost).toHaveBeenCalledExactlyOnceWith(host));
	expect(host.getAttribute(ISLAND_MODULE_ATTRIBUTE)).toBe('/island.js');
});

it('hydrates an island once when a navigation keeps it while its module loads', async () => {
	let finish = (): void => {};
	hydrateIslandHost.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
	const host = addHost({ 'on:interaction': 'click' });
	const button = host.querySelector('button')!;
	const onClick = vi.fn();
	button.addEventListener('click', onClick);
	navigate();

	button.click();
	await Promise.resolve();
	navigate();
	button.click();
	await vi.waitFor(() => expect(hydrateIslandHost).toHaveBeenCalled());
	expect(onClick).not.toHaveBeenCalled();
	finish();

	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(2));
	expect(hydrateIslandHost).toHaveBeenCalledTimes(1);
});

it('tries again on the next click after its code failed to load, and not by itself', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	hydrateIslandHost.mockRejectedValueOnce(new Error('offline'));
	const host = addHost({ 'on:idle': true });
	const button = host.querySelector('button')!;
	const onClick = vi.fn();
	button.addEventListener('click', onClick);
	navigate();

	button.click();
	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(1));
	expect(host.getAttribute(LATE_ISLAND_MODULE_ATTRIBUTE)).toBe('/island.js');
	expect(host.hasAttribute(ISLAND_MODULE_ATTRIBUTE)).toBe(false);
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(hydrateIslandHost).toHaveBeenCalledTimes(1);

	button.click();
	await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(2));
	expect(hydrateIslandHost).toHaveBeenCalledTimes(2);
	expect(host.getAttribute(ISLAND_MODULE_ATTRIBUTE)).toBe('/island.js');
	vi.restoreAllMocks();
});

it('gives onMouseEnter of React the hover that started the island, when it waits for mouseover', async () => {
	const onMouseEnter = vi.fn();
	const host = addHost({ 'on:interaction': 'mouseover' });
	hydrateIslandHost.mockImplementation(async (island) => {
		const button = createElement('button', { type: 'button', onMouseEnter }, '0');
		flushSync(() => void hydrateRoot(island, button));
	});
	navigate();

	await userEvent.hover(host.querySelector('button')!);

	await vi.waitFor(() => expect(onMouseEnter).toHaveBeenCalledOnce());
});

it('releases the listeners of a host that left the page, and loads nothing for it', async () => {
	const host = addHost({ 'on:interaction': 'mouseenter' });
	const release = vi.spyOn(host, 'removeEventListener');
	navigate();
	expect(release).not.toHaveBeenCalled();

	host.remove();
	await vi.waitFor(() => expect(release).toHaveBeenCalled());
	expect(release.mock.calls.map(([type]) => type).sort()).toEqual(['click', 'mouseenter', 'submit']);
	host.dispatchEvent(new MouseEvent('mouseenter'));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(hydrateIslandHost).not.toHaveBeenCalled();
});

beforeAll(() => {
	const script = document.createElement('script');
	script.textContent = EARLY_CLICK_RECORDER;
	document.head.append(script);
});

/** A host whose clicks are recorded, as React stamps it, with a count of the clicks its button gets. */
function addRecordedHost(trigger: object) {
	const host = addHost(trigger);
	host.setAttribute(EARLY_CLICKS_ATTRIBUTE, '');
	const button = host.querySelector('button')!;
	const onClick = vi.fn();
	button.addEventListener('click', onClick);
	return { host, button, onClick };
}

it('starts at once the island that was clicked before its trigger was bound, and no other', async () => {
	const clicked = addRecordedHost({ 'on:interaction': 'keydown' });
	const other = addRecordedHost({ 'on:interaction': 'keydown' });
	clicked.button.click();

	navigate();

	await vi.waitFor(() => expect(hydrateIslandHost).toHaveBeenCalledExactlyOnceWith(clicked.host));
	expect(other.host.getAttribute(LATE_ISLAND_MODULE_ATTRIBUTE)).toBe('/island.js');
});

it('drops the clicks made before a load failed', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	hydrateIslandHost.mockRejectedValueOnce(new Error('offline'));
	const { host, button, onClick } = addRecordedHost({ 'on:interaction': 'mouseenter' });
	button.click();

	navigate();
	await vi.waitFor(() => expect(hydrateIslandHost).toHaveBeenCalledTimes(1));
	await new Promise((resolve) => setTimeout(resolve, 100));
	navigate();
	await new Promise((resolve) => setTimeout(resolve, 100));

	expect(hydrateIslandHost).toHaveBeenCalledTimes(1);
	await replayEarlyEvents(host, takeEarlyEvents(host), FOREIGN_SUBTREE_TAG);
	expect(onClick).toHaveBeenCalledTimes(1);
	vi.restoreAllMocks();
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerHeadingAnchors } from './heading-anchors.ts';

let unregister: () => void = () => {};
const startUrl = window.location.href;

function renderHeading(): { anchor: HTMLAnchorElement; status: HTMLElement } {
	document.body.innerHTML = `
		<h2 id="where-the-types-come-from">Where the types come from<a class="docs-heading-anchor" href="#where-the-types-come-from" aria-label="Link to section: Where the types come from" data-copy-button><svg aria-hidden="true" data-copy-icon="copy"></svg><svg aria-hidden="true" data-copy-icon="check"></svg></a></h2>
		<div role="status" aria-live="polite" data-copy-status></div>
	`;
	const anchor = document.querySelector<HTMLAnchorElement>('.docs-heading-anchor');
	const status = document.querySelector<HTMLElement>('[data-copy-status]');
	if (!anchor || !status) throw new Error('Expected the heading fixture to render');
	return { anchor, status };
}

describe('heading anchors', () => {
	beforeEach(() => {
		unregister = registerHeadingAnchors();
	});

	afterEach(() => {
		unregister();
		window.history.replaceState(window.history.state, '', startUrl);
		vi.restoreAllMocks();
		document.body.innerHTML = '';
	});

	it('copies the page URL from location with the heading hash, sets the hash and announces the copy', async () => {
		const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
		window.history.replaceState(window.history.state, '', '/base/docs/core/request-locals?tab=1');
		const { anchor, status } = renderHeading();
		const historyLength = window.history.length;

		anchor.click();

		const expected = `${window.location.origin}/base/docs/core/request-locals?tab=1#where-the-types-come-from`;
		expect(writeText).toHaveBeenCalledWith(expected);
		expect(window.location.href).toBe(expected);
		expect(window.history.length).toBe(historyLength);
		await vi.waitFor(() => expect(status.textContent).toBe('Link copied to clipboard'));
		expect(anchor.dataset.copyState).toBe('copied');
		expect(anchor.getAttribute('aria-label')).toBe('Link to section: Where the types come from');
	});

	it('announces failure when the clipboard rejects, and still sets the hash', async () => {
		vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
		const { anchor, status } = renderHeading();

		anchor.click();

		await vi.waitFor(() => expect(status.textContent).toBe('Could not copy link'));
		expect(anchor.dataset.copyState).toBe('error');
		expect(window.location.hash).toBe('#where-the-types-come-from');
	});

	it('leaves a click with a modifier key to the browser', () => {
		const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
		const { anchor } = renderHeading();
		let defaultPrevented: boolean | undefined;
		document.addEventListener(
			'click',
			(event) => {
				defaultPrevented = event.defaultPrevented;
				event.preventDefault();
			},
			{ once: true },
		);

		anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));

		expect(writeText).not.toHaveBeenCalled();
		expect(defaultPrevented).toBe(false);
	});

	it('stops handling clicks once unregistered', () => {
		const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
		const { anchor } = renderHeading();
		unregister();
		anchor.addEventListener('click', (event) => event.preventDefault(), { once: true });

		anchor.click();

		expect(writeText).not.toHaveBeenCalled();
	});
});

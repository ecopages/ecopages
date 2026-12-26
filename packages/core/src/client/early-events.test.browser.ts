import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	EARLY_CLICK_RECORDER,
	EARLY_CLICKS_ATTRIBUTE,
	hasEarlyEvents,
	recordEarlyEvents,
	replayEarlyEvents,
	takeEarlyEvents,
} from './early-events.ts';

/** A recorded host with `content`, and every click its elements get, by the `id` of the target. */
function addHost(content: string) {
	const host = document.createElement('div');
	host.setAttribute(EARLY_CLICKS_ATTRIBUTE, '');
	host.innerHTML = content;
	document.body.append(host);
	const clicks: string[] = [];
	host.addEventListener('click', (event) => clicks.push((event.target as Element).id));
	const click = (id: string) => host.querySelector<HTMLElement>(`#${id}`)!.click();
	return { host, clicks, click };
}

const replay = (host: HTMLElement) => replayEarlyEvents(host, takeEarlyEvents(host), 'x-foreign');

beforeAll(() => {
	const script = document.createElement('script');
	script.textContent = EARLY_CLICK_RECORDER;
	document.head.append(script);
});

afterEach(() => {
	document.body.replaceChildren();
});

describe('early clicks', () => {
	it('dispatches the recorded clicks once, in order, and records none after that', async () => {
		const { host, clicks, click } = addHost('<button id="a"></button><button id="b" type="button"></button>');
		click('a');
		click('b');
		click('a');
		clicks.length = 0;
		expect(hasEarlyEvents(host)).toBe(true);

		await replay(host);
		expect(clicks).toEqual(['a', 'b', 'a']);

		click('a');
		expect(hasEarlyEvents(host)).toBe(false);
		await replay(host);
		expect(clicks).toEqual(['a', 'b', 'a', 'a']);
	});

	it('records nothing outside a host with the attribute, and nothing a listener on the way stops', () => {
		const { host, click } = addHost('<button id="a"></button>');
		host.querySelector('button')!.addEventListener('click', (event) => event.stopPropagation(), { once: true });
		click('a');
		expect(hasEarlyEvents(host)).toBe(false);

		host.removeAttribute(EARLY_CLICKS_ATTRIBUTE);
		click('a');
		expect(hasEarlyEvents(host)).toBe(false);
	});

	it('leaves alone what the click does in the browser', () => {
		const { host } = addHost('<input id="box" type="checkbox"><a id="link" href="#early">link</a>');
		const link = new MouseEvent('click', { bubbles: true, cancelable: true });
		host.querySelector('#link')!.dispatchEvent(link);
		host.querySelector<HTMLInputElement>('#box')!.click();

		expect(link.defaultPrevented).toBe(false);
		expect(host.querySelector<HTMLInputElement>('#box')!.checked).toBe(true);
		history.replaceState(null, '', location.pathname + location.search);
	});

	it.each([
		['a link', '<a href="#x"><span id="hit">x</span></a>'],
		['a submit button', '<form onsubmit="return false"><button><span id="hit">x</span></button></form>'],
		['a submit input', '<form onsubmit="return false"><input id="hit" type="submit"></form>'],
		['a reset button', '<form><button id="hit" type="reset">x</button></form>'],
		['a checkbox', '<input id="hit" type="checkbox">'],
		['a radio button', '<input id="hit" type="radio">'],
		['a summary', '<details><summary id="hit">x</summary></details>'],
		['a label of a field', '<label><span id="hit">x</span><input type="checkbox"></label>'],
		['a popover button', '<button id="hit" type="button" popovertarget="p">x</button><div id="p" popover></div>'],
		['a button inside a link', '<a href="#x"><button id="hit" type="button">x</button></a>'],
	])('does not dispatch a click on %s again, since the browser acted on it', async (_name, content) => {
		const { host, clicks, click } = addHost(content);
		click('hit');
		const first = [...clicks];
		expect(hasEarlyEvents(host)).toBe(true);

		await replay(host);

		expect(clicks).toEqual(first);
		history.replaceState(null, '', location.pathname + location.search);
	});

	it.each([
		['a button outside a form', '<button id="hit">x</button>'],
		['a plain button inside a form', '<form><button id="hit" type="button">x</button></form>'],
		['a text field', '<input id="hit" type="text">'],
		['a link without an address', '<a><span id="hit">x</span></a>'],
	])('dispatches a click on %s again', async (_name, content) => {
		const { host, clicks, click } = addHost(content);
		click('hit');

		await replay(host);

		expect(clicks).toEqual(['hit', 'hit']);
	});

	it('dispatches nothing on an element that left the page', async () => {
		const { host, click } = addHost('<button id="a"></button>');
		const onClick = vi.fn();
		const button = host.querySelector('button')!;
		button.addEventListener('click', onClick);
		click('a');
		button.remove();

		await replay(host);

		expect(onClick).toHaveBeenCalledTimes(1);
	});

	it('does not repeat a click for the listeners that heard it, inside foreign content or above the host', async () => {
		const { host, clicks } = addHost(
			'<div id="own"><x-foreign id="foreign"><button id="in"></button></x-foreign></div>',
		);
		const heard = vi.fn();
		const button = host.querySelector('button')!;
		button.addEventListener('click', heard);
		document.addEventListener('click', heard);
		button.click();
		expect(heard).toHaveBeenCalledTimes(2);
		clicks.length = 0;

		await replay(host);

		expect(clicks).toEqual(['foreign']);
		expect(heard).toHaveBeenCalledTimes(2);
		button.click();
		expect(heard).toHaveBeenCalledTimes(4);
		document.removeEventListener('click', heard);
	});

	it('dispatches a click inside a custom element on that element', async () => {
		const { host, clicks } = addHost('<x-like id="like"></x-like>');
		const inner = document.createElement('button');
		const heard = vi.fn();
		inner.addEventListener('click', heard);
		host.querySelector('#like')!.attachShadow({ mode: 'open' }).append(inner);
		inner.click();
		clicks.length = 0;

		await replay(host);

		expect(clicks).toEqual(['like']);
		expect(heard).toHaveBeenCalledTimes(1);
	});

	it('dispatches a click on a host inside the foreign content of another one on its own element', async () => {
		const outer = document.createElement('x-foreign');
		document.body.append(outer);
		const { host, clicks, click } = addHost('<button id="a"></button>');
		outer.append(host);
		click('a');
		clicks.length = 0;

		await replay(host);

		expect(clicks).toEqual(['a']);
	});

	it('dispatches a click in a host inside another one for both, each up to its own host', async () => {
		const outer = addHost('<x-foreign id="outer-foreign"></x-foreign>');
		const inner = addHost('<x-foreign id="inner-foreign"><button id="a"></button></x-foreign>');
		outer.host.firstElementChild!.append(inner.host);
		inner.click('a');
		for (const { clicks } of [outer, inner]) clicks.length = 0;

		await replay(inner.host);
		expect([inner.clicks, outer.clicks]).toEqual([['inner-foreign'], []]);

		await replay(outer.host);
		expect([inner.clicks, outer.clicks]).toEqual([['inner-foreign'], ['outer-foreign']]);
	});

	it('records none after they were taken', () => {
		const { host, click } = addHost('<button id="a"></button>');
		click('a');
		takeEarlyEvents(host);
		click('a');

		expect(hasEarlyEvents(host)).toBe(false);
	});
});

describe('the events a trigger names', () => {
	const typed = () => new InputEvent('input', { data: 's', bubbles: true });

	function addLoadingHost(content: string) {
		const { host, click } = addHost(`<button id="a"></button>${content}`);
		const loading = new AbortController();
		click('a');
		recordEarlyEvents(host, ['input', 'mouseenter'], loading.signal);
		const recorded = () => takeEarlyEvents(host).map(([target, , event]) => `${event.type} ${target.id}`);
		return { host, loading, recorded };
	}

	it('are recorded once after the clicks, whether they bubble or not, and only in the host', () => {
		const { host, recorded } = addLoadingHost('<input id="b">');
		const outside = document.body.appendChild(document.createElement('input'));
		outside.dispatchEvent(typed());
		host.querySelector('input')!.dispatchEvent(typed());
		host.querySelector('input')!.dispatchEvent(new MouseEvent('mouseenter'));

		expect(recorded()).toEqual(['click a', 'input b', 'mouseenter b']);
	});

	it('are recorded once when a trigger inside the host holds them and dispatches them again', () => {
		const { host, recorded } = addLoadingHost('<div><input id="b"></div>');
		const field = host.querySelector('input')!;
		const hold = (event: Event) => event.stopImmediatePropagation();
		field.parentElement!.addEventListener('input', hold, { capture: true, once: true });
		field.dispatchEvent(typed());
		field.dispatchEvent(typed());

		expect(recorded()).toEqual(['click a', 'input b']);
	});

	it('are recorded until the signal aborts', () => {
		const { host, loading, recorded } = addLoadingHost('<input id="b">');
		loading.abort();
		host.querySelector('input')!.dispatchEvent(typed());
		host.querySelector('input')!.dispatchEvent(new MouseEvent('mouseenter'));

		expect(recorded()).toEqual(['click a']);
	});
});

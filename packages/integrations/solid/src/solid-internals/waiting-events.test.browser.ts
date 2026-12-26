import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FAILED_LOAD_ATTRIBUTE } from '../root/root-element.ts';
import { holdEventsIn, returnEvents } from './waiting-events.ts';

type Recorder = { events?: unknown[] | null; completed?: WeakSet<Element> | null };
const scope = globalThis as unknown as { _$HY?: Recorder };

beforeEach(() => {
	document.body.innerHTML = [
		'<eco-solid-root data-late><i></i></eco-solid-root>',
		'<eco-solid-root data-late><b></b><eco-solid-root><s></s></eco-solid-root></eco-solid-root>',
		'<u></u>',
	].join('');
});

afterEach(() => {
	delete scope._$HY;
	document.body.replaceChildren();
});

const record = (...selectors: string[]) => {
	const events = selectors.map((selector) => [document.querySelector(selector), new Event(`on-${selector}`)]);
	scope._$HY = { events, completed: new WeakSet() };
	return events;
};
const names = () => scope._$HY!.events?.map((recorded) => (recorded as [Element, Event])[1].type.slice(3));
const hosts = () => document.querySelectorAll('[data-late]');

it('keeps the events of roots that wait out of the queue, and gives each root its own back in order', () => {
	const queue = record('i', 'u', 'b', 'i');
	const [first, second] = hosts();

	holdEventsIn('[data-late]');
	expect(names()).toEqual(['u']);
	expect(scope._$HY!.events).toBe(queue);
	expect(document.querySelectorAll('[data-eco-used-root]')).toHaveLength(2);

	returnEvents(first!);
	expect(names()).toEqual(['i', 'i', 'u']);
	expect(first!.hasAttribute('data-eco-used-root')).toBe(false);
	expect(second!.hasAttribute('data-eco-used-root')).toBe(true);
});

it('leaves the events of a root nested in one that waits in the queue', () => {
	record('s', 'b');

	holdEventsIn('[data-late]');

	expect(names()).toEqual(['s']);
});

it('gives the events and the set of hydrated elements back after Solid stopped recording', () => {
	record('i');
	const { completed } = scope._$HY!;
	const host = hosts()[0]!;
	holdEventsIn('[data-late]');
	scope._$HY = { events: null, completed: null };

	returnEvents(host);

	expect(names()).toEqual(['i']);
	expect(scope._$HY.completed).toBe(completed);
});

it('drops the clicks made before a load of the root failed, and keeps its other events', () => {
	const host = hosts()[0]!;
	const element = document.querySelector('i')!;
	const [click, input] = [new Event('click'), new Event('input')];
	const failedAt = performance.now();
	host.setAttribute(FAILED_LOAD_ATTRIBUTE, `${failedAt}`);
	let retry = new Event('click');
	while (retry.timeStamp <= failedAt) retry = new Event('click');
	scope._$HY = { events: [click, input, retry].map((event) => [element, event]), completed: new WeakSet() };

	holdEventsIn('[data-late]');
	returnEvents(host);

	const left = scope._$HY.events!.map((recorded) => (recorded as [Element, Event])[1]);
	expect(left).toHaveLength(2);
	expect(left[0]).toBe(input);
	expect(left[1]).toBe(retry);
});

it('changes nothing without a recorder, after Solid stopped, or for a root nobody used', () => {
	const host = hosts()[0]!;
	expect(() => holdEventsIn('[data-late]')).not.toThrow();
	scope._$HY = { events: null, completed: null };
	expect(() => holdEventsIn('[data-late]')).not.toThrow();
	record('u');
	holdEventsIn('[data-late]');
	returnEvents(host);

	expect(names()).toEqual(['u']);
	expect(host.hasAttribute('data-eco-used-root')).toBe(false);
});

describe('a recorder in another form', () => {
	it.each<[string, () => Recorder]>([
		['no queue', () => ({ completed: new WeakSet() })],
		['no set of hydrated elements', () => ({ events: [] })],
		['an entry without its element first', () => ({ events: [[new Event('click')]], completed: new WeakSet() })],
		['an entry that is no tuple', () => ({ events: [{}], completed: new WeakSet() })],
	])('fails for %s', (_, recorder) => {
		scope._$HY = recorder();

		expect(() => holdEventsIn('[data-late]')).toThrow('records events in a form @ecopages/solid cannot read');
	});
});

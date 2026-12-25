import { afterEach, beforeEach, expect, it } from 'vitest';
import { holdEventsIn, returnEvents } from './waiting-events.ts';

type Recorder = { events: unknown[] | null; completed: WeakSet<Element> | null };
const scope = globalThis as unknown as { _$HY?: Recorder };

beforeEach(() => {
	document.body.innerHTML = '<p data-late><i></i></p><p data-late><b></b></p><u></u>';
});

afterEach(() => {
	delete scope._$HY;
	document.body.replaceChildren();
});

const record = (...selectors: string[]) => {
	const events = selectors.map((selector) => [document.querySelector(selector), selector]);
	scope._$HY = { events, completed: new WeakSet() };
	return events;
};
const names = () => scope._$HY!.events?.map((recorded) => (recorded as [Element, string])[1]);

it('keeps the events of roots that wait out of the queue, and gives each root its own back in order', () => {
	const queue = record('i', 'u', 'b', 'i');
	const [first, second] = document.querySelectorAll('p');

	holdEventsIn('[data-late]');
	expect(names()).toEqual(['u']);
	expect(scope._$HY!.events).toBe(queue);
	expect(document.querySelectorAll('[data-eco-used-root]')).toHaveLength(2);

	returnEvents(first!);
	expect(names()).toEqual(['i', 'i', 'u']);
	expect(first!.hasAttribute('data-eco-used-root')).toBe(false);
	expect(second!.hasAttribute('data-eco-used-root')).toBe(true);
});

it('gives the events back after Solid stopped recording', () => {
	record('i');
	const host = document.querySelector('p')!;
	holdEventsIn('[data-late]');
	scope._$HY = { events: null, completed: null };

	returnEvents(host);

	expect(names()).toEqual(['i']);
	expect(scope._$HY.completed).toBeInstanceOf(WeakSet);
});

it('changes nothing without a recorder, or for a root nobody used', () => {
	const host = document.querySelector('p')!;
	expect(() => holdEventsIn('[data-late]')).not.toThrow();
	record('u');
	holdEventsIn('[data-late]');
	returnEvents(host);

	expect(names()).toEqual(['u']);
	expect(host.hasAttribute('data-eco-used-root')).toBe(false);
});

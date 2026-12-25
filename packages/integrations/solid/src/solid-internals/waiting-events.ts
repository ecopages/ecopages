/**
 * The clicks and inputs Solid's hydration script recorded in roots that wait for a trigger.
 *
 * @module
 */

import { USED_ROOT_ATTRIBUTE } from '../root/root-element.ts';

/** An event as `_$HY.events` holds it, after the hydratable element it belongs to. */
type RecordedEvent = [element: Element, ...rest: unknown[]];

/** Solid sets both to `null` once every root it knows is hydrated, and records nothing from then on. */
export type Recorder = { events?: RecordedEvent[] | null; completed?: WeakSet<Element> | null };

const held = new WeakMap<Element, RecordedEvent[]>();

const readRecorder = () => (globalThis as { _$HY?: Recorder })._$HY;

/**
 * Takes the events in roots that wait, which `selector` matches, out of Solid's queue and keeps them.
 *
 * @remarks
 * Solid replays the events in order, and waits at one whose element is not hydrated yet. One in a root that waits
 * would hold back those of every other root.
 */
export function holdEventsIn(selector: string): void {
	const events = readRecorder()?.events;
	if (!events) return;
	for (const recorded of events.splice(0)) {
		const host = recorded[0].closest(selector);
		if (!host) {
			events.push(recorded);
			continue;
		}
		held.set(host, [...(held.get(host) ?? []), recorded]);
		host.setAttribute(USED_ROOT_ATTRIBUTE, '');
	}
}

/** Gives Solid the kept events of `host` back, right before it hydrates and replays them. */
export function returnEvents(host: Element): void {
	const events = held.get(host);
	const recorder = readRecorder();
	if (!events || !recorder) return;
	held.delete(host);
	host.removeAttribute(USED_ROOT_ATTRIBUTE);
	recorder.events ??= [];
	recorder.completed ??= new WeakSet();
	recorder.events.unshift(...events);
}

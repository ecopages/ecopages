/**
 * The clicks and inputs Solid's hydration script recorded in roots that wait for a trigger.
 *
 * @module
 */

import { FAILED_LOAD_ATTRIBUTE, ROOT_TAG, USED_ROOT_ATTRIBUTE } from '../root/root-element.ts';
import { unreadableHydrationState } from './hydration-state.ts';

/** An event as `_$HY.events` holds it, after the hydratable element it belongs to. */
type RecordedEvent = [element: Element, event: Event, ...rest: unknown[]];

/** Solid sets both to `null` once every root it knows is hydrated, and records nothing from then on. */
export type Recorder = { events?: RecordedEvent[] | null; completed?: WeakSet<Element> | null };

/** The events of one root, and the set of hydrated elements Solid had when they were taken from it. */
type Held = { events: RecordedEvent[]; completed: WeakSet<Element> };

const held = new WeakMap<Element, Held>();

const readRecorder = () => (globalThis as { _$HY?: Recorder })._$HY;

const isRecordedEvent = (recorded: unknown): boolean =>
	Array.isArray(recorded) && recorded[0] instanceof Element && recorded[1] instanceof Event;

/**
 * Takes the events whose nearest root waits, which `selector` matches, out of Solid's queue and keeps them.
 *
 * @remarks
 * Solid replays the events in order, and waits at one whose element is not hydrated yet. One in a root that waits
 * would hold back those of every other root. An event belongs to the nearest root only: one in a root nested in a
 * waiting one is replayed when its own root hydrates.
 */
export function holdEventsIn(selector: string): void {
	const recorder = readRecorder();
	if (!recorder || recorder.events === null) return;
	const { events, completed } = recorder;
	if (!Array.isArray(events) || !(completed instanceof WeakSet) || !events.every(isRecordedEvent)) {
		throw unreadableHydrationState('The page records events in a form @ecopages/solid cannot read.');
	}
	for (const recorded of events.splice(0)) {
		const host = recorded[0].closest(ROOT_TAG);
		if (!host?.matches(selector)) {
			events.push(recorded);
			continue;
		}
		held.set(host, { events: [...(held.get(host)?.events ?? []), recorded], completed });
		host.setAttribute(USED_ROOT_ATTRIBUTE, '');
	}
}

/**
 * Gives Solid the kept events of `host` back, right before it hydrates and replays them.
 *
 * @remarks
 * A click made before a load of the root failed is dropped: the visitor saw nothing happen and clicked again.
 *
 * Solid gets its own set of hydrated elements back too. With a new one it would record every later click on an
 * element it hydrated before.
 */
export function returnEvents(host: Element): void {
	const kept = held.get(host);
	const recorder = readRecorder();
	if (!kept || !recorder) return;
	held.delete(host);
	host.removeAttribute(USED_ROOT_ATTRIBUTE);
	const failedAt = Number(host.getAttribute(FAILED_LOAD_ATTRIBUTE) ?? Number.NEGATIVE_INFINITY);
	recorder.events ??= [];
	recorder.completed ??= kept.completed;
	recorder.events.unshift(...kept.events.filter(([, event]) => event.type !== 'click' || event.timeStamp > failedAt));
}

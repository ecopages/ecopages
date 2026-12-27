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

/** The events of each root that waits. */
const held = new WeakMap<Element, RecordedEvent[]>();

/** The elements Solid hydrated in this document. It forgets them when it stops recording. */
let hydrated: WeakSet<Element> | undefined;

function readRecorder(): Recorder | undefined {
	const recorder = (globalThis as { _$HY?: Recorder })._$HY;
	hydrated = recorder?.completed ?? hydrated;
	return recorder;
}

/**
 * Has Solid record events again after it stopped.
 *
 * @remarks
 * Solid gets its own set of hydrated elements back too. With a new one it would record every later click on an
 * element it hydrated before.
 */
function resume(recorder: Recorder): RecordedEvent[] {
	recorder.completed ??= hydrated;
	return (recorder.events ??= []);
}

/** Records the events of the roots a client navigation brought, as the page load does for those of its document. */
export function recordNewRoots(): void {
	const recorder = readRecorder();
	if (recorder && hydrated) resume(recorder);
}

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
	const { events } = recorder;
	if (!Array.isArray(events) || !(recorder.completed instanceof WeakSet) || !events.every(isRecordedEvent)) {
		throw unreadableHydrationState('The page records events in a form @ecopages/solid cannot read.');
	}
	for (const recorded of events.splice(0)) {
		const host = recorded[0].closest(ROOT_TAG);
		if (!host?.matches(selector)) {
			events.push(recorded);
			continue;
		}
		held.set(host, [...(held.get(host) ?? []), recorded]);
		host.setAttribute(USED_ROOT_ATTRIBUTE, '');
	}
}

/**
 * Gives Solid the kept events of `host` back, right before it hydrates and replays them.
 *
 * @remarks
 * A click made before a load of the root failed is dropped: the visitor saw nothing happen and clicked again.
 */
export function returnEvents(host: Element): void {
	const kept = held.get(host);
	const recorder = readRecorder();
	if (!kept || !recorder) return;
	held.delete(host);
	host.removeAttribute(USED_ROOT_ATTRIBUTE);
	const failedAt = Number(host.getAttribute(FAILED_LOAD_ATTRIBUTE) ?? Number.NEGATIVE_INFINITY);
	resume(recorder).unshift(...kept.filter(([, event]) => event.type !== 'click' || event.timeStamp > failedAt));
}

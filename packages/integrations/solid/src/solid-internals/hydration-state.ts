import { onHydrationEnd } from 'solid-js';
import { SUPPORTED_SOLID_VERSIONS } from '../solid.constants.ts';

/**
 * What Solid's hydration script keeps in `_$HY`: `r` holds the data of the server render by hydration id, and `events`
 * the clicks and inputs made before hydration, each after the element it belongs to.
 */
type HydrationState = {
	done?: boolean;
	r: Record<string, unknown>;
	events?: [element: Element, ...unknown[]][] | null;
};

function readHydrationState(): HydrationState {
	const state = (globalThis as { _$HY?: Partial<HydrationState> })._$HY;
	if (typeof state?.r !== 'object') {
		throw new Error(
			`[ecopages] The page has no hydration data @ecopages/solid can read. It supports solid-js and @solidjs/web ${SUPPORTED_SOLID_VERSIONS}.`,
		);
	}
	return state as HydrationState;
}

/**
 * Lets Solid hydrate another root of the document.
 *
 * @remarks
 * Solid marks its state done after the first hydration and from then on renders a root anew, which would replace the
 * server HTML a client navigation brings.
 */
export function reopenHydration(): void {
	readHydrationState().done = false;
}

/**
 * Drops the recorded events inside the elements `selector` matches.
 *
 * @remarks
 * Solid replays the events in order, and waits at one whose element is not hydrated yet. One in a root that waits for
 * its trigger would hold back those of every other root.
 */
export function dropEventsIn(selector: string): void {
	const { events } = readHydrationState();
	if (!events) return;
	for (let index = events.length - 1; index >= 0; index--) {
		if (events[index]![0].closest(selector)) events.splice(index, 1);
	}
}

/**
 * Drops the server data of one root once hydration ends: the next document uses the same ids for its own.
 */
export function forgetHydrationData(renderId: string): void {
	onHydrationEnd(() => {
		const { r: data } = readHydrationState();
		for (const id of Object.keys(data)) if (id.startsWith(renderId)) delete data[id];
	});
}

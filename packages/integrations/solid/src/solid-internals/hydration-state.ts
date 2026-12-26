import { onHydrationEnd } from 'solid-js';
import { SUPPORTED_SOLID_VERSIONS } from '../solid.constants.ts';

/** What Solid's hydration script keeps in `_$HY`: `r` holds the data of the server render by hydration id. */
type HydrationState = { done?: boolean; r: Record<string, unknown> };

/** For what Solid's hydration script keeps in `_$HY` in a form this package does not read. */
export function unreadableHydrationState(problem: string): Error {
	return new Error(`[ecopages] ${problem} It supports solid-js and @solidjs/web ${SUPPORTED_SOLID_VERSIONS}.`);
}

function readHydrationState(): HydrationState {
	const state = (globalThis as { _$HY?: Partial<HydrationState> })._$HY;
	if (state === undefined) {
		throw new Error(
			'[ecopages] The inline script Solid hydrates with did not run, so the page does not respond. A Content-Security-Policy that allows no inline script blocks it: give the page a nonce.',
		);
	}
	if (typeof state.r !== 'object') {
		throw unreadableHydrationState('The page has no hydration data @ecopages/solid can read.');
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
 * Drops the server data of one root once hydration ends: the next document uses the same ids for its own.
 */
export function forgetHydrationData(renderId: string): void {
	onHydrationEnd(() => {
		const { r: data } = readHydrationState();
		for (const id of Object.keys(data)) if (id.startsWith(renderId)) delete data[id];
	});
}

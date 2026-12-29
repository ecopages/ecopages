import { onHydrationEnd } from 'solid-js';
import { SUPPORTED_SOLID_VERSIONS } from '../solid.constants.ts';

/**
 * What Solid's hydration script keeps in `_$HY`: `r` holds the data of the server render by hydration id, and
 * `modules` and `loading` the modules of `lazy` by the hydration id of their call.
 */
type HydrationState = {
	done?: boolean;
	r: Record<string, unknown>;
	modules?: Record<string, unknown>;
	loading?: Record<string, unknown>;
};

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
 * Loads the modules of `lazy` in the server render of one root, so `hydrate` finds them and runs at once.
 *
 * @remarks
 * Solid lists them by the root and by each `<Loading>`, under keys that end in `_assets`. It would load them itself,
 * but then hydrates after `hydrate` returned, and renders the root anew when one fails to load.
 */
export async function loadLazyModules(renderId: string): Promise<void> {
	const state = readHydrationState();
	const modules = (state.modules ??= {});
	const listed = Object.entries(state.r)
		.filter(([key]) => key.startsWith(renderId) && key.endsWith('_assets'))
		.flatMap(([, urls]) => Object.entries(urls as Record<string, string>));
	await Promise.all(
		listed.map(async ([id, url]) => {
			modules[id] = await import(/* @vite-ignore */ new URL(url, document.baseURI).href);
		}),
	);
}

/** The scripts in which Solid's server render writes the data it hydrates with. */
function isHydrationDataScript(script: HTMLScriptElement): boolean {
	return !script.src && /_\$HY\.r\[|\$R\[/.test(script.textContent ?? '');
}

/**
 * Puts the server data of a root in a fetched document in place, before its markup is.
 *
 * @remarks
 * The data is code, so it runs as scripts. The fetched ones carry the nonce of the live document, which core gave them.
 * Data under the same ids that a navigation left when a newer one replaced it goes first.
 */
export function adoptHydrationData(host: Element, renderId: string): void {
	deleteHydrationData(renderId);
	for (const script of host.querySelectorAll('script')) {
		if (!isHydrationDataScript(script)) continue;
		const copy = document.createElement('script');
		const nonce = script.getAttribute('nonce');
		if (nonce) copy.nonce = nonce;
		copy.textContent = script.textContent;
		document.head.append(copy);
		copy.remove();
	}
}

function deleteHydrationData(renderId: string): void {
	const { r: data, modules = {}, loading = {} } = readHydrationState();
	for (const byId of [data, modules, loading]) {
		for (const id of Object.keys(byId)) if (id.startsWith(renderId)) delete byId[id];
	}
}

/**
 * Drops the server data of one root once hydration ends: the next document uses the same ids for its own.
 */
export function forgetHydrationData(renderId: string): void {
	onHydrationEnd(() => deleteHydrationData(renderId));
}

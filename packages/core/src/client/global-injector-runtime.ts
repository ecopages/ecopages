import { initGlobalInjector } from '@ecopages/scripts-injector/global';
import { GLOBAL_INJECTOR_MAP_TYPE, PARTIAL_MAP_ATTRIBUTE, PARTIAL_MAP_EVENT } from '../types/partial.ts';

let stopInjector: (() => void) | undefined;

function pruneStaleTriggerMaps(): void {
	const mapScripts = Array.from(
		document.querySelectorAll(`script[type="${GLOBAL_INJECTOR_MAP_TYPE}"]:not([${PARTIAL_MAP_ATTRIBUTE}])`),
	);
	const latestMapScript = mapScripts.at(-1);
	for (const mapScript of mapScripts) {
		if (mapScript !== latestMapScript) mapScript.remove();
	}
}

/**
 * Starts the global lazy-script injector for the document and keeps it fresh across client navigations.
 *
 * @remarks
 * This Browser Runtime module holds the listener and the injector so that the package script that calls it holds
 * no state. A second call stops the first run before it starts again, which is what a rerun of the script needs.
 * After a client navigation the script does not run again, so the injector refreshes on `eco:after-swap`, and a
 * stale trigger map the navigation left behind is removed before it does. The maps partials brought stay beside the
 * latest page map until that navigation, which removes them too.
 */
export function startGlobalInjector(): void {
	stopGlobalInjector();

	const injector = initGlobalInjector();

	const handlePartialMap = () => injector.refresh();
	const handleAfterSwap = () => {
		for (const map of document.querySelectorAll(`script[${PARTIAL_MAP_ATTRIBUTE}]`)) map.remove();
		pruneStaleTriggerMaps();
		injector.refresh();
	};

	document.addEventListener('eco:after-swap', handleAfterSwap);
	document.addEventListener(PARTIAL_MAP_EVENT, handlePartialMap);
	pruneStaleTriggerMaps();

	stopInjector = () => {
		document.removeEventListener('eco:after-swap', handleAfterSwap);
		document.removeEventListener(PARTIAL_MAP_EVENT, handlePartialMap);
		injector.cleanup();
	};
}

/** Stops the running injector, if any. Tests call it between runs. */
export function stopGlobalInjector(): void {
	const stop = stopInjector;
	stopInjector = undefined;
	stop?.();
}

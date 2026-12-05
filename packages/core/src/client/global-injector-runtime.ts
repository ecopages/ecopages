import { initGlobalInjector } from '@ecopages/scripts-injector/global';

let stopInjector: (() => void) | undefined;

function pruneStaleTriggerMaps(): void {
	const mapScripts = Array.from(document.querySelectorAll('script[type="ecopages/global-injector-map"]'));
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
 * stale trigger map the navigation left behind is removed before it does.
 */
export function startGlobalInjector(): void {
	stopGlobalInjector();

	const injector = initGlobalInjector();

	const handleAfterSwap = () => {
		pruneStaleTriggerMaps();
		injector.refresh();
	};

	document.addEventListener('eco:after-swap', handleAfterSwap);
	pruneStaleTriggerMaps();

	stopInjector = () => {
		document.removeEventListener('eco:after-swap', handleAfterSwap);
		injector.cleanup();
	};
}

/** Stops the running injector, if any. Tests call it between runs. */
export function stopGlobalInjector(): void {
	const stop = stopInjector;
	stopInjector = undefined;
	stop?.();
}

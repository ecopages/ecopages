/**
 * Boots the global lazy-script injector once per document.
 *
 * @remarks
 * Core links this module as a package script on every page with lazy Browser Scripts, next to the
 * `ecopages/global-injector-map` data script that lists their triggers. It imports no per-page code, so every
 * page links the same file. After a client navigation the module does not run again, so the injector refreshes
 * on `eco:after-swap`, and a stale trigger map the navigation left behind is removed before it does.
 */
import { initGlobalInjector } from '@ecopages/scripts-injector/global';

type GlobalInjectorWindow = Window & { __ecoGlobalInjectorCleanup?: () => void };

function pruneStaleTriggerMaps(): void {
	const mapScripts = Array.from(document.querySelectorAll('script[type="ecopages/global-injector-map"]'));
	const latestMapScript = mapScripts.at(-1);
	for (const mapScript of mapScripts) {
		if (mapScript !== latestMapScript) mapScript.remove();
	}
}

const globalScope = window as GlobalInjectorWindow;
globalScope.__ecoGlobalInjectorCleanup?.();

const injector = initGlobalInjector();

const handleAfterSwap = () => {
	pruneStaleTriggerMaps();
	injector.refresh();
};

document.addEventListener('eco:after-swap', handleAfterSwap);
pruneStaleTriggerMaps();

globalScope.__ecoGlobalInjectorCleanup = () => {
	document.removeEventListener('eco:after-swap', handleAfterSwap);
	injector.cleanup();
};

/**
 * The static bootstrap of React Island Hosts with a trigger.
 *
 * @remarks
 * Core links it as a package script on every Page that has such Islands. It imports neither React nor a component
 * before a trigger fires. A production build puts the modules this package shares in one chunk, and that chunk imports
 * React when an app has a foreign boundary. So this module imports none of them: it repeats the names below, which
 * their types check, and keeps its state in {@link startLateIslands}.
 *
 * @module
 */
import { registerRerunScript } from '@ecopages/core/client';
import { bindTrigger, type LoadTrigger } from '@ecopages/scripts-injector/triggers';
import type * as names from '../../bundling/bootstrap-package-paths.ts';

const SCRIPT_ID: typeof names.LATE_ISLAND_BOOTSTRAP_SCRIPT_ID = 'ecopages-react-late-island-bootstrap';
const LATE_MODULE: typeof names.LATE_ISLAND_MODULE_ATTRIBUTE = 'data-eco-late-island-module';
const LATE_TRIGGER: typeof names.LATE_ISLAND_TRIGGER_ATTRIBUTE = 'data-eco-late-island-trigger';
const ISLAND_MODULE: typeof names.ISLAND_MODULE_ATTRIBUTE = 'data-eco-island-module';

/** Takes the module URL off the host at once, so a navigation while the module loads does not bind the host again. */
async function hydrate(host: HTMLElement): Promise<void> {
	const url = host.getAttribute(LATE_MODULE);
	if (url === null) return;
	host.removeAttribute(LATE_MODULE);
	const { hydrateIslandHost } = await import('./island-bootstrap.ts');
	if (!host.isConnected) return;
	host.setAttribute(ISLAND_MODULE, url);
	await hydrateIslandHost(host);
}

function startLateIslands(): void {
	const waiting = new Map<HTMLElement, () => void>();

	/**
	 * Binds the trigger of each host that waits.
	 *
	 * @remarks
	 * A host bound before is bound again: a navigation can keep it and replace what is inside, which `on:visible`
	 * watches.
	 */
	const bindHosts = (): void => {
		for (const unbind of waiting.values()) unbind();
		waiting.clear();
		for (const host of document.querySelectorAll<HTMLElement>(`[${LATE_MODULE}]`)) {
			const trigger: LoadTrigger = JSON.parse(host.getAttribute(LATE_TRIGGER) ?? '{}');
			const start = (): Promise<void> => {
				waiting.delete(host);
				return hydrate(host);
			};
			waiting.set(host, bindTrigger(host, trigger, start));
		}
	};

	registerRerunScript(SCRIPT_ID, bindHosts);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindHosts, { once: true });
	else bindHosts();
}

startLateIslands();

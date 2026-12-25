/**
 * The static bootstrap of React Island Hosts with a trigger.
 *
 * @remarks
 * Core links it as a package script on every Page that has such Islands. It imports neither React nor a component
 * before a trigger fires, so a Page whose Islands all wait loads this module alone.
 *
 * @module
 */
import { registerRerunScript } from '@ecopages/core/client';
import { bindTrigger, type LoadTrigger } from '@ecopages/scripts-injector/triggers';
import {
	ISLAND_MODULE_ATTRIBUTE,
	LATE_ISLAND_BOOTSTRAP_SCRIPT_ID,
	LATE_ISLAND_MODULE_ATTRIBUTE,
	LATE_ISLAND_TRIGGER_ATTRIBUTE,
} from '../../bundling/bootstrap-package-paths.ts';

const waiting = new Map<HTMLElement, () => void>();

/** Takes the module URL off the host at once, so a navigation while the module loads does not bind the host again. */
async function hydrate(host: HTMLElement): Promise<void> {
	waiting.delete(host);
	const url = host.getAttribute(LATE_ISLAND_MODULE_ATTRIBUTE);
	if (url === null) return;
	host.removeAttribute(LATE_ISLAND_MODULE_ATTRIBUTE);
	const { hydrateIslandHost } = await import('./island-bootstrap.ts');
	if (!host.isConnected) return;
	host.setAttribute(ISLAND_MODULE_ATTRIBUTE, url);
	await hydrateIslandHost(host);
}

/**
 * Binds the trigger of each host that waits.
 *
 * @remarks
 * A host bound before is bound again: a navigation can keep it and replace what is inside, which `on:visible` watches.
 */
function bindHosts(): void {
	for (const unbind of waiting.values()) unbind();
	waiting.clear();
	for (const host of document.querySelectorAll<HTMLElement>(`[${LATE_ISLAND_MODULE_ATTRIBUTE}]`)) {
		const trigger: LoadTrigger = JSON.parse(host.getAttribute(LATE_ISLAND_TRIGGER_ATTRIBUTE) ?? '{}');
		waiting.set(
			host,
			bindTrigger(host, trigger, () => hydrate(host)),
		);
	}
}

registerRerunScript(LATE_ISLAND_BOOTSTRAP_SCRIPT_ID, bindHosts);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindHosts, { once: true });
else bindHosts();

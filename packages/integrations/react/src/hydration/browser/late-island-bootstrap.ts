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

async function hydrate(host: HTMLElement): Promise<void> {
	waiting.delete(host);
	const { hydrateIslandHost } = await import('./island-bootstrap.ts');
	const url = host.getAttribute(LATE_ISLAND_MODULE_ATTRIBUTE);
	if (!host.isConnected || url === null) return;
	host.removeAttribute(LATE_ISLAND_MODULE_ATTRIBUTE);
	host.setAttribute(ISLAND_MODULE_ATTRIBUTE, url);
	await hydrateIslandHost(host);
}

/** Binds the trigger of each host that arrived, and removes those of hosts a navigation took away. */
function bindHosts(): void {
	for (const [host, unbind] of waiting) {
		if (host.isConnected) continue;
		unbind();
		waiting.delete(host);
	}
	for (const host of document.querySelectorAll<HTMLElement>(`[${LATE_ISLAND_MODULE_ATTRIBUTE}]`)) {
		if (waiting.has(host)) continue;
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

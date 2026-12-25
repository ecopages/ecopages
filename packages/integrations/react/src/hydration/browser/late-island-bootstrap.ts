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

/** What starts an Island again after its code failed to load: the next click or submit. */
const RETRY: LoadTrigger = { 'on:interaction': 'click' };

/**
 * Loads the code of a host and hydrates it.
 *
 * @remarks
 * The module URL leaves the host at once, so a navigation while the module loads does not bind the host again. It comes
 * back when loading fails, or when the host left the page before.
 */
async function hydrate(host: HTMLElement): Promise<void> {
	const url = host.getAttribute(LATE_MODULE);
	if (url === null || !host.isConnected) return;
	host.removeAttribute(LATE_MODULE);
	try {
		const { hydrateIslandHost } = await import('./island-bootstrap.ts');
		if (!host.isConnected) {
			host.setAttribute(LATE_MODULE, url);
			return;
		}
		host.setAttribute(ISLAND_MODULE, url);
		await hydrateIslandHost(host);
	} catch (error) {
		host.removeAttribute(ISLAND_MODULE);
		host.setAttribute(LATE_MODULE, url);
		throw error;
	}
}

function startLateIslands(): void {
	const waiting = new Map<HTMLElement, () => void>();

	/** Releases the hosts that left the page, with what they listen to. */
	const observer = new MutationObserver((mutations) => {
		if (mutations.every(({ removedNodes }) => removedNodes.length === 0)) return;
		for (const [host, unbind] of waiting) {
			if (host.isConnected) continue;
			unbind();
			forget(host);
		}
	});

	const forget = (host: HTMLElement): void => {
		waiting.delete(host);
		if (waiting.size === 0) observer.disconnect();
	};

	const bind = (host: HTMLElement, trigger: LoadTrigger): void => {
		const start = async (): Promise<void> => {
			forget(host);
			try {
				await hydrate(host);
			} catch (error) {
				setTimeout(bindAgain, 0, host);
				throw error;
			}
		};
		if (waiting.size === 0) observer.observe(document.documentElement, { childList: true, subtree: true });
		waiting.set(host, bindTrigger(host, trigger, start));
	};

	/**
	 * Lets the next click try a host whose code failed to load.
	 *
	 * @remarks
	 * It runs in a task of its own, after the events held for the host are replayed: a replayed click would start it
	 * again at once, and again after each failure.
	 */
	const bindAgain = (host: HTMLElement): void => {
		if (host.isConnected && host.hasAttribute(LATE_MODULE) && !waiting.has(host)) bind(host, RETRY);
	};

	/**
	 * Binds the trigger of each host that waits.
	 *
	 * @remarks
	 * A host bound before is bound again: a navigation can keep it and replace what is inside, which `on:visible`
	 * watches.
	 */
	const bindHosts = (): void => {
		for (const [host, unbind] of waiting) {
			unbind();
			forget(host);
		}
		for (const host of document.querySelectorAll<HTMLElement>(`[${LATE_MODULE}]`)) {
			bind(host, JSON.parse(host.getAttribute(LATE_TRIGGER) ?? '{}'));
		}
	};

	registerRerunScript(SCRIPT_ID, bindHosts);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindHosts, { once: true });
	else bindHosts();
}

startLateIslands();

import { bindTrigger, type LoadTrigger } from '@ecopages/scripts-injector/triggers';
import { registerRerunScript } from './navigation-scripts/registry.ts';

export type LateIslandsOptions = {
	/** The id of the bootstrap script that calls this. */
	scriptId: string;
	/** Holds the module URL of a host until its trigger fires. */
	lateModuleAttribute: string;
	/** Holds the trigger of the host as JSON. */
	triggerAttribute: string;
	/** Gets the module URL when the trigger fires. The Integration hydrates the hosts that have it. */
	moduleAttribute: string;
	/**
	 * Whether the visitor used the host before its trigger was bound. It then starts without waiting for the trigger.
	 *
	 * @remarks
	 * For an Integration that records early events and replays them when it hydrates the host.
	 */
	wasUsed?(host: HTMLElement): boolean;
	/**
	 * Called for a host whose code failed to load, once the events held for it are replayed and before its retry is
	 * bound.
	 *
	 * @remarks
	 * An Integration that records early events uses it, so the retry does not act on them.
	 */
	onLoadFailed?(host: HTMLElement): void;
	/** Loads what hydrates a host. It resolves once the host can take events. */
	loadHydration(): Promise<(host: HTMLElement) => Promise<void>>;
};

/** What starts an Island again after its code failed to load: the next click or submit. */
const RETRY: LoadTrigger = { 'on:interaction': 'click' };

/** Starts an Island at once, and keeps the events that come while it loads. */
const SOON: LoadTrigger = { 'on:idle': true };

/**
 * Hydrates the Island Hosts with a trigger, each when its trigger fires, now and after each client navigation.
 *
 * @remarks
 * Nothing of the framework loads before that.
 */
export function startLateIslands({
	scriptId,
	lateModuleAttribute,
	triggerAttribute,
	moduleAttribute,
	wasUsed = () => false,
	onLoadFailed = () => {},
	loadHydration,
}: LateIslandsOptions): void {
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

	/**
	 * Loads the code of a host and hydrates it.
	 *
	 * @remarks
	 * The module URL leaves the host at once, so a navigation while the module loads does not bind the host again. It
	 * comes back when loading fails, or when the host left the page before.
	 */
	const hydrate = async (host: HTMLElement): Promise<void> => {
		const url = host.getAttribute(lateModuleAttribute);
		if (url === null || !host.isConnected) return;
		host.removeAttribute(lateModuleAttribute);
		try {
			const hydrateHost = await loadHydration();
			if (!host.isConnected) {
				host.setAttribute(lateModuleAttribute, url);
				return;
			}
			host.setAttribute(moduleAttribute, url);
			await hydrateHost(host);
		} catch (error) {
			host.removeAttribute(moduleAttribute);
			host.setAttribute(lateModuleAttribute, url);
			throw error;
		}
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
		onLoadFailed(host);
		if (host.isConnected && host.hasAttribute(lateModuleAttribute) && !waiting.has(host)) bind(host, RETRY);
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
		for (const host of document.querySelectorAll<HTMLElement>(`[${lateModuleAttribute}]`)) {
			bind(host, wasUsed(host) ? SOON : JSON.parse(host.getAttribute(triggerAttribute) ?? '{}'));
		}
	};

	registerRerunScript(scriptId, bindHosts);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindHosts, { once: true });
	else bindHosts();
}

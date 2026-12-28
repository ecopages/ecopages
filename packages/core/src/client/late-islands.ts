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
	 * Goes on recording a used host while it loads: its clicks, and the events of `types`, which are those its trigger
	 * names. `signal` aborts when the load ends. Its submits are held here.
	 *
	 * @remarks
	 * Such a host gets no trigger. A bound trigger catches every event on the host until it is ready, the recorded ones
	 * the Integration dispatches again too, and would run those after the ones made while it loads.
	 */
	recordWhileLoading?(host: HTMLElement, types: readonly string[], signal: AbortSignal): void;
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

/**
 * Holds the clicks made while a used host loads. `bindNow` starts the host itself.
 *
 * @remarks
 * A browser can count as busy for two seconds after the visitor moved the mouse, so waiting for idle alone is too late.
 */
const WHILE_LOADING: LoadTrigger = { 'on:idle': true };

/** The events `trigger` names, without the clicks and submits every host keeps. */
function namedEventsOf(trigger: LoadTrigger): string[] {
	const names = trigger['on:interaction']?.split(',').map((name) => name.trim()) ?? [];
	return names.filter((name) => name !== '' && name !== 'click' && name !== 'submit');
}

/** How long a held submit waits for its island, as long as a trigger holds an event. */
const SUBMIT_LIMIT_MS = 10_000;

/** Holds the submits made in `host` until `ready` settles, and then submits the forms again. */
function holdSubmits(host: HTMLElement, ready: Promise<void>): void {
	const holding = new AbortController();
	const limit = new Promise<void>((resolve) => setTimeout(resolve, SUBMIT_LIMIT_MS));
	const released = Promise.race([ready.catch(() => {}), limit]).then(() => holding.abort());
	const hold = (event: SubmitEvent) => {
		if (event.defaultPrevented) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		const form = event.target as HTMLFormElement;
		const submitter = event.submitter as HTMLButtonElement | null;
		void released.then(() => {
			if (form.isConnected) form.requestSubmit(submitter?.form === form ? submitter : null);
		});
	};
	host.addEventListener('submit', hold, { capture: true, signal: holding.signal });
}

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
	recordWhileLoading,
	onLoadFailed = () => {},
	loadHydration,
}: LateIslandsOptions): void {
	const waiting = new Map<HTMLElement, () => void>();
	const detached = new WeakSet<HTMLElement>();
	const readTrigger = (host: HTMLElement): LoadTrigger => JSON.parse(host.getAttribute(triggerAttribute) ?? '{}');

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

	const start = async (host: HTMLElement): Promise<void> => {
		waiting.delete(host);
		try {
			await hydrate(host);
		} catch (error) {
			setTimeout(bindAgain, 0, host);
			throw error;
		}
	};

	const bind = (host: HTMLElement, trigger: LoadTrigger, run = () => start(host)): void => {
		waiting.set(host, bindTrigger(host, trigger, run));
	};

	/**
	 * Starts a host the visitor used before its trigger was bound.
	 *
	 * @remarks
	 * The trigger gets the same promise, so it holds clicks until the host is ready, and it logs a failed load.
	 */
	const bindNow = (host: HTMLElement): void => {
		bind(host, WHILE_LOADING, () => started);
		const started = start(host);
		started.catch(() => {});
	};

	/** Starts a used host the Integration goes on recording. */
	const startRecorded = (host: HTMLElement, record: NonNullable<typeof recordWhileLoading>): void => {
		const loading = new AbortController();
		record(host, namedEventsOf(readTrigger(host)), loading.signal);
		const started = start(host).finally(() => loading.abort());
		holdSubmits(host, started);
		started.catch((error) => console.error('[ecopages] An island failed to start:', error));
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

	const selector = `[${lateModuleAttribute}]`;
	const bindWaitingHost = (host: HTMLElement): void => {
		if (!host.isConnected || waiting.has(host)) return;
		detached.delete(host);
		if (!wasUsed(host)) bind(host, readTrigger(host));
		else if (recordWhileLoading) startRecorded(host, recordWhileLoading);
		else bindNow(host);
	};

	/**
	 * Releases triggers for detached hosts and binds them again if the same hosts are reinserted.
	 *
	 * @remarks
	 * Weakly track detached hosts so dropping a host releases it and adding it again restores its trigger.
	 */
	const observer = new MutationObserver((mutations) => {
		if (mutations.some(({ removedNodes }) => removedNodes.length > 0)) {
			for (const [host, unbind] of waiting) {
				if (host.isConnected) continue;
				unbind();
				waiting.delete(host);
				detached.add(host);
			}
		}
		for (const { addedNodes } of mutations) {
			for (const node of addedNodes) {
				if (!(node instanceof Element) || !node.isConnected) continue;
				if (node instanceof HTMLElement && node.matches(selector) && detached.has(node)) bindWaitingHost(node);
				for (const host of node.querySelectorAll<HTMLElement>(selector)) {
					if (detached.has(host)) bindWaitingHost(host);
				}
			}
		}
	});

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
			waiting.delete(host);
		}
		document.querySelectorAll<HTMLElement>(selector).forEach(bindWaitingHost);
	};

	const startObserving = (): void => {
		bindHosts();
		observer.observe(document.documentElement, { childList: true, subtree: true });
	};

	registerRerunScript(scriptId, bindHosts);
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', startObserving, { once: true });
	} else startObserving();
}

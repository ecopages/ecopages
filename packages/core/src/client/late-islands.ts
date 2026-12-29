import { bindTrigger, type LoadTrigger } from '@ecopages/scripts-injector/triggers';
import { registerIslandAdapter } from './island-lifecycle.ts';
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
function holdSubmits(host: HTMLElement, ready: Promise<void>, disposed: AbortSignal): void {
	const holding = new AbortController();
	let timeout: ReturnType<typeof setTimeout>;
	const limit = new Promise<void>((resolve) => {
		timeout = setTimeout(resolve, SUBMIT_LIMIT_MS);
		disposed.addEventListener('abort', () => resolve(), { once: true, signal: holding.signal });
	});
	const released = Promise.race([ready.catch(() => {}), limit]).then(() => {
		clearTimeout(timeout);
		holding.abort();
	});
	const hold = (event: SubmitEvent) => {
		if (event.defaultPrevented) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		const form = event.target as HTMLFormElement;
		const submitter = event.submitter as HTMLButtonElement | null;
		void released.then(() => {
			if (!disposed.aborted && form.isConnected) form.requestSubmit(submitter?.form === form ? submitter : null);
		});
	};
	host.addEventListener('submit', hold, { capture: true, signal: holding.signal });
}

type WaitingHost = {
	isCurrent: () => boolean;
	unbind?: () => void;
	recording?: AbortController;
	retry?: ReturnType<typeof setTimeout>;
	loadingUrl?: string;
};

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
}: LateIslandsOptions): () => void {
	const waiting = new Map<HTMLElement, WaitingHost>();
	const readTrigger = (host: HTMLElement): LoadTrigger => JSON.parse(host.getAttribute(triggerAttribute) ?? '{}');

	const restoreModule = (host: HTMLElement, url: string): void => {
		host.removeAttribute(moduleAttribute);
		host.setAttribute(lateModuleAttribute, url);
	};

	/**
	 * Takes the late module attribute while the Integration loads. Explicit teardown restores it so a later
	 * mount can start again, and the original attempt cannot interfere.
	 */
	const start = async (host: HTMLElement, state: WaitingHost): Promise<void> => {
		const url = host.getAttribute(lateModuleAttribute);
		if (url === null || !state.isCurrent()) return;
		state.loadingUrl = url;
		host.removeAttribute(lateModuleAttribute);
		try {
			const hydrateHost = await loadHydration();
			if (!state.isCurrent()) return;
			host.setAttribute(moduleAttribute, url);
			await hydrateHost(host);
			if (!state.isCurrent()) return;
			state.loadingUrl = undefined;
			waiting.delete(host);
		} catch (error) {
			if (!state.isCurrent()) return;
			state.loadingUrl = undefined;
			restoreModule(host, url);
			state.retry = setTimeout(() => {
				onLoadFailed(host);
				if (state.isCurrent()) bind(host, state, RETRY);
			}, 0);
			throw error;
		}
	};

	const bind = (
		host: HTMLElement,
		state: WaitingHost,
		trigger: LoadTrigger,
		run = () => start(host, state),
	): void => {
		state.unbind = bindTrigger(host, trigger, run);
	};

	/** Keeps recording the visitor's early clicks and other trigger events until hydration is ready. */
	const startRecorded = (host: HTMLElement, state: WaitingHost, record: NonNullable<typeof recordWhileLoading>) => {
		const recording = (state.recording = new AbortController());
		record(host, namedEventsOf(readTrigger(host)), recording.signal);
		const disposed = new AbortController();
		state.unbind = () => disposed.abort();
		const started = start(host, state).finally(() => recording.abort());
		holdSubmits(host, started, disposed.signal);
		started.catch((error) => console.error('[ecopages] An island failed to start:', error));
	};

	const adapter = registerIslandAdapter({
		selector: `[${lateModuleAttribute}]`,
		async mount(hosts, isCurrent) {
			for (const host of hosts) {
				const state: WaitingHost = { isCurrent: () => isCurrent(host) };
				waiting.set(host, state);
				if (!wasUsed(host)) bind(host, state, readTrigger(host));
				else if (recordWhileLoading) startRecorded(host, state, recordWhileLoading);
				else {
					bind(host, state, WHILE_LOADING, () => started);
					const started = start(host, state);
					started.catch(() => {});
				}
			}
		},
		unmount(host) {
			const state = waiting.get(host);
			if (!state) return;
			waiting.delete(host);
			state.unbind?.();
			state.recording?.abort();
			clearTimeout(state.retry);
			if (state.loadingUrl !== undefined) restoreModule(host, state.loadingUrl);
		},
	});

	const mount = () => {
		void adapter.mount().catch((error) => console.error('[ecopages] An island trigger failed to bind:', error));
	};

	/** A navigation can keep a waiting host and replace the child its visibility trigger observes. */
	const rerun = () => {
		for (const [host, state] of waiting) {
			if (!host.isConnected || state.loadingUrl !== undefined || !host.hasAttribute(lateModuleAttribute))
				continue;
			state.unbind?.();
			bind(host, state, readTrigger(host));
		}
		mount();
	};

	const unregister = registerRerunScript(scriptId, rerun);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
	else mount();
	return () => {
		document.removeEventListener('DOMContentLoaded', mount);
		unregister();
		adapter.dispose();
	};
}

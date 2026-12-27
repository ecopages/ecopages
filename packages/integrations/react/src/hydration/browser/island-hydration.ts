/**
 * Browser-side React Island Host lifecycle.
 *
 * @remarks
 * Each Island Host describes itself: the server stamps the URL of its component module and the id of its
 * component on the host. `@ecopages/react/island-bootstrap` calls {@link bootIslands} with its React runtime, which
 * imports the modules the hosts name and hydrates each host in place. This module itself has no React import.
 */

import { registerRerunScript } from '@ecopages/core/client';
import { replayEarlyEvents, takeEarlyEvents } from '@ecopages/core/internal/client';
import {
	ECO_HYDRATED_ATTRIBUTE,
	ISLAND_BOOTSTRAP_SCRIPT_ID,
	ISLAND_COMPONENT_REF_ATTRIBUTE,
	ISLAND_MODULE_ATTRIBUTE,
} from '../../bundling/bootstrap-package-paths.ts';
import { FOREIGN_SUBTREE_TAG } from '../foreign-subtree.ts';
import { liftLazyTriggers } from './lazy-triggers.ts';
import { getIslandHydrationRuntime, type IslandHydrationRuntime } from './island-runtime.ts';

export type { IslandHydrationRuntime } from './island-runtime.ts';

export type IslandComponent = (props: Record<string, unknown>) => unknown;

export type IslandReactRuntime = {
	hydrateRoot: (
		target: HTMLElement,
		tree: unknown,
		options?: {
			identifierPrefix?: string;
			onRecoverableError?: (error: unknown) => void;
			onUncaughtError?: (error: unknown) => void;
		},
	) => IslandRoot;
	createElement: (type: unknown, props: Record<string, unknown>) => unknown;
	useEffect: (effect: () => void, dependencies: unknown[]) => void;
	useLayoutEffect: (effect: () => void, dependencies: unknown[]) => void;
};

export type IslandRoot = {
	render: (tree: unknown) => void;
	unmount: () => void;
};

/** What the bootstrap supplies: React, and how it loads a component module. */
export type IslandBootstrapOptions = {
	runtime: IslandReactRuntime;
	importModule?: (url: string) => Promise<Record<string, unknown>>;
};

export type IslandHydrationOptions = Required<IslandBootstrapOptions> & { runtimeState: IslandHydrationRuntime };

/** @internal */
export function findComponentById(module: Record<string, unknown>, componentRef: string): IslandComponent | undefined {
	return Object.values(module).find(
		(entry): entry is IslandComponent =>
			typeof entry === 'function' &&
			(entry as { config?: { identity?: { id?: string } } }).config?.identity?.id === componentRef,
	);
}

/**
 * Selects the component a module exports for one Island Host.
 *
 * @remarks
 * Component identity is preferred when a file exports several components; each
 * declaration has its own id, so the file alone cannot tell them apart. The
 * default export and then the first function remain fallbacks for
 * modules without framework identity metadata.
 *
 * @internal
 */
export function resolveComponent(module: Record<string, unknown>, componentRef: string): IslandComponent | null {
	const matchById = componentRef ? findComponentById(module, componentRef) : undefined;
	if (matchById) return matchById;
	if (typeof module.default === 'function') return module.default as IslandComponent;
	return Object.values(module).find((entry): entry is IslandComponent => typeof entry === 'function') ?? null;
}

function getComponentId(target: HTMLElement): string | null {
	return target.getAttribute('data-eco-component-id');
}

function getIslandIdentity(target: HTMLElement): string {
	return getComponentId(target) ?? target.getAttribute('data-eco-component-key') ?? 'unknown';
}

/** @internal */
export function getModuleUrl(target: HTMLElement): string {
	return target.getAttribute(ISLAND_MODULE_ATTRIBUTE) ?? '';
}

/** @internal */
export function getComponentRef(target: HTMLElement): string {
	return target.getAttribute(ISLAND_COMPONENT_REF_ATTRIBUTE) ?? '';
}

/** @internal */
export function getComponentKey(target: HTMLElement): string {
	return `${getModuleUrl(target)}#${getComponentRef(target)}`;
}

type IslandLifecycleProps = {
	target: HTMLElement;
	runtimeState: IslandHydrationRuntime;
	runtime: IslandReactRuntime;
	Component: IslandComponent;
	props: Record<string, unknown>;
};

/**
 * Adds the initial-commit marker while keeping one stable React component type
 * around the application component. A stable type lets HMR update props without
 * remounting this lifecycle boundary on every render.
 *
 * @remarks
 * The recording of early events ends in a layout effect, inside the commit: React answers an event from then on, and one
 * made before a passive effect ran would be recorded and answered twice. They are dispatched again after the effects of
 * the component, which its handlers can need.
 */
function IslandLifecycle({ target, runtimeState, runtime, Component, props }: IslandLifecycleProps): unknown {
	runtime.useLayoutEffect(() => {
		const record = runtimeState.hosts.get(target);
		if (record) record.earlyEvents = takeEarlyEvents(target);
	}, [target, runtimeState]);
	runtime.useEffect(() => {
		const record = runtimeState.hosts.get(target);
		if (!record) return;
		record.restoreTriggers();
		target.setAttribute(ECO_HYDRATED_ATTRIBUTE, 'true');
		record.hydrated = true;
		void replayEarlyEvents(target, record.earlyEvents, FOREIGN_SUBTREE_TAG).then(record.markReady);
		record.onHydrated?.();
		record.onHydrated = undefined;
	}, [target, runtimeState, runtime]);
	return runtime.createElement(Component, props);
}

/**
 * Decodes the serialized props stamped on an Island Host by the server.
 * Malformed or non-object payloads become an empty props object so a broken
 * diagnostic attribute cannot prevent the rest of the page from hydrating.
 *
 * @remarks
 * Decodes the format core's `encodeIslandProps` writes in `islands/island-host.ts` (base64 of UTF-8 JSON). It is
 * inlined so this module does not pull core's server-side island code into the browser.
 */
function readProps(target: HTMLElement): Record<string, unknown> {
	try {
		const encoded = target.getAttribute('data-eco-props') ?? 'e30=';
		const parsed: unknown = JSON.parse(
			new TextDecoder().decode(Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))),
		);
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

/**
 * Unmounts a disconnected island and removes only its matching registry entry.
 *
 * @remarks
 * Connectivity is checked by the observer callback, after the mutation batch,
 * so moving a host within the document does not release its React root.
 * A host that leaves before it hydrated never gets ready, so whoever waits for it, such as the recorder of early
 * events, is let go here.
 */
function releaseIsland(target: HTMLElement, runtimeState: IslandHydrationRuntime): void {
	if (target.isConnected) return;
	const record = runtimeState.hosts.get(target);
	if (!record) return;
	runtimeState.hosts.delete(target);
	target.removeAttribute(ECO_HYDRATED_ATTRIBUTE);
	record.root.unmount();
	takeEarlyEvents(target);
	record.markReady();
}

/**
 * Installs the one document observer shared by all islands on the page.
 * The observer releases roots for removed hosts and their descendants.
 */
function ensureObserver(runtimeState: IslandHydrationRuntime): void {
	if (runtimeState.observer || !document.documentElement) return;
	runtimeState.observer = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			for (const node of mutation.removedNodes) {
				if (!(node instanceof HTMLElement)) continue;
				releaseIsland(node, runtimeState);
				for (const target of node.querySelectorAll<HTMLElement>('[data-eco-island]'))
					releaseIsland(target, runtimeState);
			}
		}
	});
	runtimeState.observer.observe(document.documentElement, { childList: true, subtree: true });
}

/**
 * The tree of the root of `target`, which shows `component` with the props the server stamped on the host.
 *
 * @internal
 */
export function createIslandTree(
	target: HTMLElement,
	component: IslandComponent,
	{ runtime, runtimeState }: Pick<IslandHydrationOptions, 'runtime' | 'runtimeState'>,
): unknown {
	return runtime.createElement(IslandLifecycle, {
		target,
		runtimeState,
		runtime,
		Component: component,
		props: readProps(target),
	});
}

/**
 * Hydrates one server-emitted Island Host in place and records its lifecycle.
 *
 * @remarks
 * The record is attached immediately after `hydrateRoot` returns so
 * duplicate startup and HMR can see the host before React's initial effect runs. React reports an error for a root
 * unmounted before it hydrated, which is what leaving the page does, so a host already released reports none.
 * The component id prefixes the ids of `useId`, as it did on the server.
 *
 * @internal
 */
export function hydrateTarget(
	target: HTMLElement,
	component: IslandComponent,
	{ runtime, runtimeState }: IslandHydrationOptions,
): void {
	let markReady = (): void => {};
	const ready = new Promise<void>((resolve) => (markReady = resolve));
	const restoreTriggers = liftLazyTriggers(target, runtimeState.hmr?.reportReplacedLazyTriggers);
	const root = runtime.hydrateRoot(target, createIslandTree(target, component, { runtime, runtimeState }), {
		identifierPrefix: getComponentId(target) ?? undefined,
		onRecoverableError: (error) => {
			if (runtimeState.hosts.has(target))
				console.warn('[ecopages] Island hydration error', getIslandIdentity(target), error);
		},
		onUncaughtError: (error) => {
			takeEarlyEvents(target);
			markReady();
			reportError(error);
		},
	});
	runtimeState.hosts.set(target, { root, hydrated: false, ready, earlyEvents: [], markReady, restoreTriggers });
}

/** The React Island Hosts of the document that name a module and are not hydrated yet, grouped by module URL. */
function collectPendingHosts(runtimeState: IslandHydrationRuntime): Map<string, HTMLElement[]> {
	const byModule = new Map<string, HTMLElement[]>();
	for (const host of document.querySelectorAll<HTMLElement>(`[data-eco-island][${ISLAND_MODULE_ATTRIBUTE}]`)) {
		if (runtimeState.hosts.has(host)) continue;
		const url = getModuleUrl(host);
		byModule.set(url, [...(byModule.get(url) ?? []), host]);
	}
	return byModule;
}

/**
 * Imports the module that `hosts` name and hydrates them together.
 *
 * @remarks
 * A host that already has a record is skipped, so a duplicate start never calls `hydrateRoot` twice for one host. When a
 * navigation removed them all while the module loaded, nothing is left to do.
 */
async function hydrateHostsOfModule(
	moduleUrl: string,
	hosts: readonly HTMLElement[],
	options: IslandHydrationOptions,
): Promise<void> {
	const { hmr } = options.runtimeState;
	const isShown = () => hosts.some((host) => host.isConnected);
	const module = await (hmr ? hmr.importModule(options, moduleUrl, isShown) : options.importModule(moduleUrl));
	if (!isShown()) return;
	for (const host of hosts) {
		if (!host.isConnected || options.runtimeState.hosts.has(host)) continue;
		const key = getComponentKey(host);
		const component = options.runtimeState.islandComponents[key] ?? resolveComponent(module, getComponentRef(host));
		if (!component) continue;
		options.runtimeState.islandComponents[key] = component;
		hydrateTarget(host, component, options);
	}
}

/**
 * Hydrates every pending host in the document, importing each module they name once.
 *
 * @remarks
 * A rerun after navigation hydrates only the hosts that arrived. Nothing answers the events on a host whose module
 * failed, so they are not recorded any more.
 */
export async function hydrateIslandHosts(options: IslandHydrationOptions): Promise<void> {
	ensureObserver(options.runtimeState);
	const pending = [...collectPendingHosts(options.runtimeState)];
	await Promise.all(
		pending.map(async ([moduleUrl, hosts]) => {
			try {
				await hydrateHostsOfModule(moduleUrl, hosts, options);
			} finally {
				for (const host of hosts) if (!options.runtimeState.hosts.has(host)) takeEarlyEvents(host);
			}
		}),
	);
}

/** Hydrates one host that has its module URL now, whatever the others do, and settles when it can take events. */
export type HydrateIslandHost = (host: HTMLElement) => Promise<void>;

/**
 * Hydrates the React Island Hosts of the document, now and after each client navigation.
 *
 * @param options - The React runtime, and how modules load (a dynamic `import()` by default).
 */
export function bootIslands(options: IslandBootstrapOptions): HydrateIslandHost {
	const hydration: IslandHydrationOptions = {
		runtime: options.runtime,
		importModule: options.importModule ?? ((url) => import(/* @vite-ignore */ url)),
		runtimeState: getIslandHydrationRuntime(),
	};
	const hydrate = () => {
		hydrateIslandHosts(hydration).catch((error) => console.error('[ecopages] Island hydration failed:', error));
	};
	registerRerunScript(ISLAND_BOOTSTRAP_SCRIPT_ID, hydrate);
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', hydrate, { once: true });
	} else {
		hydrate();
	}
	return async (host) => {
		ensureObserver(hydration.runtimeState);
		await hydrateHostsOfModule(getModuleUrl(host), [host], hydration);
		await hydration.runtimeState.hosts.get(host)?.ready;
	};
}

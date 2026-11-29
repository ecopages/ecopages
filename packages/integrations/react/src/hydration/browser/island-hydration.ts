/**
 * Browser-side React Island Host lifecycle.
 *
 * @remarks
 * Each Island Host describes itself: the server stamps the URL of its component module and the id of its
 * component on the host. `@ecopages/react/island-bootstrap` calls {@link bootIslands} with its React runtime, which
 * imports the modules the hosts name and hydrates each host in place. This module itself has no React import.
 */

import {
	ISLAND_BOOTSTRAP_SCRIPT_ID,
	ISLAND_COMPONENT_REF_ATTRIBUTE,
	ISLAND_MODULE_ATTRIBUTE,
} from '../../bundling/bootstrap-package-paths.ts';

export type IslandComponent = (props: Record<string, unknown>) => unknown;

export type IslandReactRuntime = {
	hydrateRoot: (
		target: HTMLElement,
		tree: unknown,
		options?: { onRecoverableError?: (error: unknown) => void },
	) => IslandRoot;
	createElement: (type: unknown, props: Record<string, unknown>) => unknown;
	useEffect: (effect: () => void, dependencies: unknown[]) => void;
};

export type IslandRoot = {
	render: (tree: unknown) => void;
	unmount: () => void;
};

type IslandRecord = {
	root: IslandRoot;
	hydrated: boolean;
	component: IslandComponent;
	pendingComponent?: IslandComponent;
};

type IslandHost = HTMLElement & { __eco_island?: IslandRecord };

/** Shared browser state for every Island Host on one document. */
export type IslandHydrationRuntime = {
	islandRoots: Record<string, IslandRoot>;
	/** The latest component of each `<module url>#<component ref>`, so a host that arrives later gets a hot update. */
	islandComponents: Record<string, IslandComponent>;
	observer?: MutationObserver;
	/** The module URLs that have an HMR handler. */
	hmrModules?: Set<string>;
};

type IslandWindowRuntime = {
	islandRoots?: Record<string, IslandRoot>;
	islandComponents?: Record<string, IslandComponent>;
	__ecoIslandRuntime?: IslandHydrationRuntime;
	hmrHandlers?: Record<string, (url: string) => Promise<void>>;
	rerunScripts?: Record<string, () => void>;
};

type IslandWindow = Window & { __ECO_PAGES__?: IslandWindowRuntime };

/** What the bootstrap supplies: React, and how it loads a component module. */
export type IslandBootstrapOptions = {
	runtime: IslandReactRuntime;
	importModule?: (url: string) => Promise<Record<string, unknown>>;
};

export type IslandHydrationOptions = Required<IslandBootstrapOptions> & { runtimeState: IslandHydrationRuntime };

/**
 * Returns the shared page runtime used by every React Island Host.
 *
 * @returns The shared mutable state used by all islands on this page.
 */
export function getIslandHydrationRuntime(): IslandHydrationRuntime {
	const pageWindow = window as IslandWindow;
	const pageRuntime = (pageWindow.__ECO_PAGES__ ??= {});
	pageRuntime.islandRoots ??= {};
	pageRuntime.islandComponents ??= {};
	pageRuntime.__ecoIslandRuntime ??= {
		islandRoots: pageRuntime.islandRoots,
		islandComponents: pageRuntime.islandComponents,
	};
	pageRuntime.__ecoIslandRuntime.islandRoots = pageRuntime.islandRoots;
	pageRuntime.__ecoIslandRuntime.islandComponents = pageRuntime.islandComponents;
	return pageRuntime.__ecoIslandRuntime;
}

function findComponentById(module: Record<string, unknown>, componentRef: string): IslandComponent | undefined {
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
 */
function resolveComponent(module: Record<string, unknown>, componentRef: string): IslandComponent | null {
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

function getModuleUrl(target: HTMLElement): string {
	return target.getAttribute(ISLAND_MODULE_ATTRIBUTE) ?? '';
}

function getComponentRef(target: HTMLElement): string {
	return target.getAttribute(ISLAND_COMPONENT_REF_ATTRIBUTE) ?? '';
}

function getComponentKey(target: HTMLElement): string {
	return `${getModuleUrl(target)}#${getComponentRef(target)}`;
}

type IslandLifecycleProps = {
	target: IslandHost;
	runtime: IslandReactRuntime;
	Component: IslandComponent;
	props: Record<string, unknown>;
};

/**
 * Adds the initial-commit marker while keeping one stable React component type
 * around the application component. A stable type lets HMR update props without
 * remounting this lifecycle boundary on every render.
 */
function IslandLifecycle({ target, runtime, Component, props }: IslandLifecycleProps): unknown {
	runtime.useEffect(() => {
		target.setAttribute('data-eco-hydrated', 'true');
		const record = target.__eco_island;
		if (!record) return;
		record.hydrated = true;
		if (record.pendingComponent) {
			const pendingComponent = record.pendingComponent;
			record.pendingComponent = undefined;
			record.root.render(
				runtime.createElement(IslandLifecycle, {
					target,
					runtime,
					Component: pendingComponent,
					props: readProps(target),
				}),
			);
		}
	}, [target, runtime]);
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
 */
function releaseIsland(target: IslandHost, runtimeState: IslandHydrationRuntime): void {
	if (target.isConnected) return;
	const record = target.__eco_island;
	if (!record) return;
	record.root.unmount();
	const componentId = getComponentId(target);
	if (componentId && runtimeState.islandRoots[componentId] === record.root) {
		delete runtimeState.islandRoots[componentId];
	}
	delete target.__eco_island;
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
				releaseIsland(node as IslandHost, runtimeState);
				for (const target of node.querySelectorAll<HTMLElement>('[data-eco-island]'))
					releaseIsland(target as IslandHost, runtimeState);
			}
		}
	});
	runtimeState.observer.observe(document.documentElement, { childList: true, subtree: true });
}

/**
 * Hydrates one server-emitted Island Host in place and records its lifecycle.
 *
 * @remarks
 * The record is attached immediately after `hydrateRoot` returns so
 * duplicate startup and HMR can see the host before React's initial effect runs.
 */
function hydrateTarget(
	target: IslandHost,
	component: IslandComponent,
	runtime: IslandReactRuntime,
	runtimeState: IslandHydrationRuntime,
): void {
	const root = runtime.hydrateRoot(
		target,
		runtime.createElement(IslandLifecycle, { target, runtime, Component: component, props: readProps(target) }),
		{
			onRecoverableError: (error) =>
				console.warn('[ecopages] Island hydration error', getIslandIdentity(target), error),
		},
	);
	const record: IslandRecord = { root, hydrated: false, component };
	target.__eco_island = record;
	const componentId = getComponentId(target);
	if (componentId) runtimeState.islandRoots[componentId] = record.root;
}

/** The React Island Hosts of the document that name a module and are not hydrated yet, grouped by module URL. */
function collectPendingHosts(): Map<string, IslandHost[]> {
	const byModule = new Map<string, IslandHost[]>();
	for (const element of document.querySelectorAll<HTMLElement>(`[data-eco-island][${ISLAND_MODULE_ATTRIBUTE}]`)) {
		const host = element as IslandHost;
		if (host.__eco_island?.root) continue;
		const url = getModuleUrl(host);
		byModule.set(url, [...(byModule.get(url) ?? []), host]);
	}
	return byModule;
}

/**
 * Registers the development HMR callback for one component module.
 *
 * @remarks
 * The callback imports the replacement module once and applies it to every host of that module, since every
 * island of one file shares its URL.
 */
function registerIslandHmr(options: IslandHydrationOptions, moduleUrl: string): void {
	options.runtimeState.hmrModules ??= new Set();
	if (options.runtimeState.hmrModules.has(moduleUrl)) return;
	options.runtimeState.hmrModules.add(moduleUrl);
	const pageWindow = window as IslandWindow;
	const pageRuntime = (pageWindow.__ECO_PAGES__ ??= {});
	pageRuntime.hmrHandlers ??= {};
	pageRuntime.hmrHandlers[moduleUrl] = async (url) => {
		updateIslandHosts(options, moduleUrl, await options.importModule(url));
	};
}

/**
 * Hydrates every pending host in the document, importing each module they name once.
 *
 * @remarks
 * A host that already has a record is skipped, so a rerun after navigation hydrates only the hosts that
 * arrived, and a duplicate start never calls `hydrateRoot` twice for one host. Hosts of one module hydrate
 * together, after one import.
 */
export async function hydrateIslandHosts(options: IslandHydrationOptions): Promise<void> {
	ensureObserver(options.runtimeState);
	await Promise.all(
		[...collectPendingHosts()].map(async ([moduleUrl, hosts]) => {
			const module = await options.importModule(moduleUrl);
			registerIslandHmr(options, moduleUrl);
			for (const host of hosts) {
				if (!host.isConnected || host.__eco_island?.root) continue;
				const key = getComponentKey(host);
				const component =
					options.runtimeState.islandComponents[key] ?? resolveComponent(module, getComponentRef(host));
				if (!component) continue;
				options.runtimeState.islandComponents[key] = component;
				hydrateTarget(host, component, options.runtime, options.runtimeState);
			}
		}),
	);
}

/**
 * Applies a hot-reloaded component module to every live host that names it.
 *
 * @remarks
 * Updates arriving before the initial commit are stored on each host and
 * rendered by {@link IslandLifecycle} after it marks that host hydrated.
 *
 * A host with a component id throws when the new module exports nothing with
 * that id, for example after the declaration was renamed. Falling back to another
 * export could render a sibling or a helper; the thrown error makes the HMR
 * client reload the page instead.
 */
export function updateIslandHosts(
	options: IslandHydrationOptions,
	moduleUrl: string,
	newModule: Record<string, unknown>,
): void {
	for (const element of document.querySelectorAll<HTMLElement>(`[data-eco-island][${ISLAND_MODULE_ATTRIBUTE}]`)) {
		const target = element as IslandHost;
		if (getModuleUrl(target) !== moduleUrl) continue;
		const componentRef = getComponentRef(target);
		const component = componentRef ? findComponentById(newModule, componentRef) : resolveComponent(newModule, '');
		if (!component) {
			if (!componentRef) continue;
			throw new Error(`[ecopages] The updated module no longer exports island component "${componentRef}".`);
		}
		options.runtimeState.islandComponents[getComponentKey(target)] = component;
		const record = target.__eco_island;
		if (!record) {
			hydrateTarget(target, component, options.runtime, options.runtimeState);
			continue;
		}
		record.component = component;
		if (!record.hydrated) {
			record.pendingComponent = component;
			continue;
		}
		record.root.render(
			options.runtime.createElement(IslandLifecycle, {
				target,
				runtime: options.runtime,
				Component: component,
				props: readProps(target),
			}),
		);
	}
}

/**
 * Hydrates the React Island Hosts of the document, now and after each client navigation.
 *
 * @param options - The React runtime, and how modules load (a dynamic `import()` by default).
 */
export function bootIslands(options: IslandBootstrapOptions): void {
	const hydration: IslandHydrationOptions = {
		runtime: options.runtime,
		importModule: options.importModule ?? ((url) => import(/* @vite-ignore */ url)),
		runtimeState: getIslandHydrationRuntime(),
	};
	const pageRuntime = ((window as IslandWindow).__ECO_PAGES__ ??= {});
	const hydrate = () => {
		hydrateIslandHosts(hydration).catch((error) => console.error('[ecopages] Island hydration failed:', error));
	};
	pageRuntime.rerunScripts ??= {};
	pageRuntime.rerunScripts[ISLAND_BOOTSTRAP_SCRIPT_ID] = hydrate;
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', hydrate, { once: true });
	} else {
		hydrate();
	}
}

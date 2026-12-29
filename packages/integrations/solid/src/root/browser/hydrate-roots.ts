import type { EcoComponent } from '@ecopages/core';
import { registerRerunScript } from '@ecopages/core/client';
import { registerIslandAdapter } from '@ecopages/core/internal/client';
import {
	HYDRATED_ATTRIBUTE,
	LATE_ROOT_MODULE_ATTRIBUTE,
	LATE_ROOT_TRIGGER_ATTRIBUTE,
	readRootElement,
	ROOT_MODULE_ATTRIBUTE,
	ROOT_TAG,
	type Root,
} from '../root-element.ts';

export type HydratableRoot = { host: HTMLElement; root: Root; component: EcoComponent };

export type HydrateRootsOptions = {
	/** The id of the bootstrap script that calls this. */
	scriptId: string;
	/** Names the framework in errors. */
	framework: string;
	/** Imports the module a root names. */
	importModule?: (moduleUrl: string) => Promise<unknown>;
	/** Records the events of the roots of the document that are not hydrated, for an Integration that replays them. */
	recordEvents?(): void;
	/** Loads what a root needs besides its module before it can hydrate in one task. */
	prepare?(root: HydratableRoot): Promise<void>;
	/** Hydrates one root and returns what disposes it. */
	hydrate(root: HydratableRoot): () => void;
};

/** Imports the module `root` names and finds its component there. */
export async function loadRootComponent(
	root: Root,
	importModule: NonNullable<HydrateRootsOptions['importModule']>,
): Promise<EcoComponent> {
	const module = (await importModule(root.moduleUrl)) as Record<string, unknown>;
	const component = Object.values(module).find(
		(value): value is EcoComponent =>
			typeof value === 'function' && (value as EcoComponent).config?.identity?.id === root.componentId,
	);
	if (!component) throw new Error(`${root.moduleUrl} does not export its component.`);
	return component;
}

/** A root that is not hydrated, also one that waits for its trigger. */
const NOT_HYDRATED = `${ROOT_TAG}:is([${ROOT_MODULE_ATTRIBUTE}], [${LATE_ROOT_MODULE_ATTRIBUTE}]):not([${HYDRATED_ATTRIBUTE}])`;

/** How long the roots whose modules arrived wait for the others after the first one, in milliseconds. */
export const LATE_ROOT_LIMIT_MS = 2000;

/**
 * Hydrates every root of the document that waits for no trigger, now and after each client navigation.
 *
 * @remarks
 * A root that fails leaves the others working, and the next mount tries one whose module did not load again. The
 * coordinator keeps roots a navigation preserves and nested roots their owner temporarily detaches.
 *
 * New roots hydrate in one task, once the last of their modules arrived. A framework that records the clicks made
 * before hydration, as Solid does, replays them and stops recording once the roots of that task are done. A module that
 * takes {@link LATE_ROOT_LIMIT_MS} longer than the first one holds the others back no more: its root hydrates when it
 * arrives, and clicks made on it before that may be lost.
 *
 * @returns Hydrates one root whose trigger fired. It rejects when that fails.
 */
export function hydrateRoots({
	scriptId,
	framework,
	importModule = (moduleUrl) => import(/* @vite-ignore */ moduleUrl),
	recordEvents = () => {},
	prepare,
	hydrate,
}: HydrateRootsOptions) {
	const disposers = new Map<HTMLElement, () => void>();

	const fail = (host: Element, error: unknown) =>
		console.error(`[ecopages] A ${framework} root failed to hydrate:`, host, error);

	const load = async (host: HTMLElement): Promise<HydratableRoot> => {
		const root = readRootElement(host);
		const component = await loadRootComponent(root, importModule);
		const loaded = { host, root, component };
		await prepare?.(loaded);
		return loaded;
	};

	const islands = registerIslandAdapter({
		selector: `${ROOT_TAG}[${ROOT_MODULE_ATTRIBUTE}]`,
		async mount(hosts, isCurrent, markFailed) {
			recordEvents();
			const hydrateRoot = (root: HydratableRoot) => {
				if (!isCurrent(root.host) || disposers.has(root.host)) return;
				disposers.set(root.host, hydrate(root));
				root.host.setAttribute(HYDRATED_ATTRIBUTE, 'true');
			};

			if (hosts.length === 1 && hosts[0]?.hasAttribute(LATE_ROOT_TRIGGER_ATTRIBUTE)) {
				const host = hosts[0];
				hydrateRoot(await load(host));
				return;
			}

			const roots = new Map<HTMLElement, HydratableRoot>();
			let hasHydrated = false;
			let limit: ReturnType<typeof setTimeout> | undefined;
			const tryHydrateRoot = (root: HydratableRoot) => {
				try {
					hydrateRoot(root);
				} catch (error) {
					fail(root.host, error);
				}
			};
			let release = () => {};
			const deadline = new Promise<void>((resolve) => (release = resolve));
			const loads = Promise.all(
				hosts.map(async (host) => {
					const root = await load(host).catch((error) => {
						markFailed(host);
						fail(host, error);
					});
					if (!root) return;
					if (hasHydrated) return tryHydrateRoot(root);
					roots.set(host, root);
					limit ??= setTimeout(release, LATE_ROOT_LIMIT_MS);
				}),
			);
			await Promise.race([loads, deadline]);
			clearTimeout(limit);
			hasHydrated = true;
			for (const host of hosts) {
				const root = roots.get(host);
				if (root) tryHydrateRoot(root);
			}
			await loads;
		},
		unmount(host) {
			const dispose = disposers.get(host);
			disposers.delete(host);
			host.removeAttribute(HYDRATED_ATTRIBUTE);
			dispose?.();
		},
	});

	const start = () =>
		void islands.mount().catch((error) => console.error(`[ecopages] ${framework} hydration failed:`, error));
	const enterPage = () => {
		if (document.querySelector(NOT_HYDRATED)) recordEvents();
	};
	document.addEventListener('eco:after-swap', enterPage);
	const unregister = registerRerunScript(scriptId, start);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
	else start();
	return Object.assign((host: HTMLElement) => islands.mountHost(host), {
		dispose() {
			document.removeEventListener('DOMContentLoaded', start);
			document.removeEventListener('eco:after-swap', enterPage);
			unregister();
			islands.dispose();
		},
	});
}

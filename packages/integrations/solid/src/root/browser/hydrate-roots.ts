import type { EcoComponent } from '@ecopages/core';
import { registerRerunScript } from '@ecopages/core/client';
import { HYDRATED_ATTRIBUTE, readRootElement, ROOT_TAG, type Root } from '../root-element.ts';

export type HydratableRoot = { host: HTMLElement; root: Root; component: EcoComponent };

export type HydrateRootsOptions = {
	/** The id of the bootstrap script that calls this. */
	scriptId: string;
	/** Names the framework in errors. */
	framework: string;
	/** Imports the module a root names. */
	importModule?: (moduleUrl: string) => Promise<unknown>;
	/** Hydrates one root and returns what disposes it. */
	hydrate(root: HydratableRoot): () => void;
};

/**
 * Hydrates every root of the document, now and after each client navigation.
 *
 * @remarks
 * A root that fails leaves the others working. A root is disposed once its element left the document, so an element
 * that a navigation keeps stays hydrated.
 *
 * All new roots hydrate in one task, after the last of their modules arrived. A framework that records the clicks made
 * before hydration, as Solid does, replays them and stops recording once the first root is done. A root that hydrated
 * later would lose the clicks made on it until then.
 */
export function hydrateRoots({
	scriptId,
	framework,
	importModule = (moduleUrl) => import(/* @vite-ignore */ moduleUrl),
	hydrate,
}: HydrateRootsOptions): void {
	const disposers = new Map<HTMLElement, () => void>();

	const fail = (host: Element, error: unknown) =>
		console.error(`[ecopages] A ${framework} root failed to hydrate:`, host, error);

	const disposeRemoved = () => {
		for (const [host, dispose] of disposers) {
			if (host.isConnected) continue;
			disposers.delete(host);
			dispose();
		}
	};

	const load = async (host: HTMLElement): Promise<HydratableRoot | undefined> => {
		try {
			const root = readRootElement(host);
			const module = (await importModule(root.moduleUrl)) as Record<string, unknown>;
			const component = Object.values(module).find(
				(value): value is EcoComponent =>
					typeof value === 'function' && (value as EcoComponent).config?.identity?.id === root.componentId,
			);
			if (!component) throw new Error(`${root.moduleUrl} does not export its component.`);
			return { host, root, component };
		} catch (error) {
			fail(host, error);
			return undefined;
		}
	};

	const hydrateNew = async () => {
		disposeRemoved();
		const hosts = [...document.querySelectorAll<HTMLElement>(ROOT_TAG)].filter((host) => !disposers.has(host));
		for (const loaded of await Promise.all(hosts.map(load))) {
			if (!loaded || disposers.has(loaded.host) || !loaded.host.isConnected) continue;
			try {
				disposers.set(loaded.host, hydrate(loaded));
				loaded.host.setAttribute(HYDRATED_ATTRIBUTE, 'true');
			} catch (error) {
				fail(loaded.host, error);
			}
		}
	};

	const start = () => void hydrateNew();
	document.addEventListener('eco:after-swap', disposeRemoved);
	registerRerunScript(scriptId, start);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
	else start();
}

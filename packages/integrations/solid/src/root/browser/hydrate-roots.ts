import type { EcoComponent } from '@ecopages/core';
import { registerRerunScript } from '@ecopages/core/client';
import { HYDRATED_ATTRIBUTE, readRootElement, ROOT_MODULE_ATTRIBUTE, ROOT_TAG, type Root } from '../root-element.ts';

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

/** How long the roots whose modules arrived wait for the others after the first one, in milliseconds. */
export const LATE_ROOT_LIMIT_MS = 2000;

/**
 * Hydrates every root of the document that waits for no trigger, now and after each client navigation.
 *
 * @remarks
 * A root that fails leaves the others working. A root is disposed once its element left the document, whether a
 * navigation or a script removed it, so an element that is only moved stays hydrated. The document is observed only
 * while a root is hydrated.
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
	hydrate,
}: HydrateRootsOptions): (host: HTMLElement) => Promise<void> {
	const disposers = new Map<HTMLElement, () => void>();

	const fail = (host: Element, error: unknown) =>
		console.error(`[ecopages] A ${framework} root failed to hydrate:`, host, error);

	/** Runs after the mutations of one task, so a host that was moved is connected again. */
	const observer = new MutationObserver(() => {
		for (const [host, dispose] of disposers) {
			if (host.isConnected) continue;
			disposers.delete(host);
			dispose();
		}
		if (disposers.size === 0) observer.disconnect();
	});

	const load = async (host: HTMLElement): Promise<HydratableRoot> => {
		const root = readRootElement(host);
		const module = (await importModule(root.moduleUrl)) as Record<string, unknown>;
		const component = Object.values(module).find(
			(value): value is EcoComponent =>
				typeof value === 'function' && (value as EcoComponent).config?.identity?.id === root.componentId,
		);
		if (!component) throw new Error(`${root.moduleUrl} does not export its component.`);
		return { host, root, component };
	};

	const hydrateRoot = (root: HydratableRoot) => {
		if (disposers.has(root.host) || !root.host.isConnected) return;
		disposers.set(root.host, hydrate(root));
		observer.observe(document.documentElement, { childList: true, subtree: true });
		root.host.setAttribute(HYDRATED_ATTRIBUTE, 'true');
	};

	const tryHydrateRoot = (root: HydratableRoot) => {
		try {
			hydrateRoot(root);
		} catch (error) {
			fail(root.host, error);
		}
	};

	const hydrateNew = async () => {
		const hosts = [...document.querySelectorAll<HTMLElement>(`${ROOT_TAG}[${ROOT_MODULE_ATTRIBUTE}]`)].filter(
			(host) => !disposers.has(host),
		);
		const roots = new Map<HTMLElement, HydratableRoot>();
		let hasHydrated = false;
		let limit: ReturnType<typeof setTimeout> | undefined;
		await new Promise<void>((resolve) => {
			const loads = hosts.map(async (host) => {
				const root = await load(host).catch((error) => fail(host, error));
				if (!root) return;
				if (hasHydrated) return tryHydrateRoot(root);
				roots.set(host, root);
				limit ??= setTimeout(resolve, LATE_ROOT_LIMIT_MS);
			});
			void Promise.all(loads).then(() => resolve());
		});
		clearTimeout(limit);
		hasHydrated = true;
		for (const host of hosts) {
			const root = roots.get(host);
			if (root) tryHydrateRoot(root);
		}
	};

	const start = () => void hydrateNew();
	registerRerunScript(scriptId, start);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
	else start();
	return async (host) => hydrateRoot(await load(host));
}

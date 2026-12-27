import type { EcoComponent } from '@ecopages/core';
import { registerRerunScript } from '@ecopages/core/client';
import {
	HYDRATED_ATTRIBUTE,
	LATE_ROOT_MODULE_ATTRIBUTE,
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

/** A root that is not hydrated, also one that waits for its trigger. */
const NOT_HYDRATED = `${ROOT_TAG}:is([${ROOT_MODULE_ATTRIBUTE}], [${LATE_ROOT_MODULE_ATTRIBUTE}]):not([${HYDRATED_ATTRIBUTE}])`;

/** How long the roots whose modules arrived wait for the others after the first one, in milliseconds. */
export const LATE_ROOT_LIMIT_MS = 2000;

/**
 * Hydrates every root of the document that waits for no trigger, now and after each client navigation.
 *
 * @remarks
 * A root that fails leaves the others working. A root is disposed once its element left the document, so an element
 * that a navigation keeps stays hydrated.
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
}: HydrateRootsOptions): (host: HTMLElement) => Promise<void> {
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

	/** Runs right after a navigation swapped the page, since the visitor can use a new root before its module arrives. */
	const enterPage = () => {
		disposeRemoved();
		if (document.querySelector(NOT_HYDRATED)) recordEvents();
	};

	const load = async (host: HTMLElement): Promise<HydratableRoot> => {
		const root = readRootElement(host);
		const module = (await importModule(root.moduleUrl)) as Record<string, unknown>;
		const component = Object.values(module).find(
			(value): value is EcoComponent =>
				typeof value === 'function' && (value as EcoComponent).config?.identity?.id === root.componentId,
		);
		if (!component) throw new Error(`${root.moduleUrl} does not export its component.`);
		const loaded = { host, root, component };
		await prepare?.(loaded);
		return loaded;
	};

	const hydrateRoot = (root: HydratableRoot) => {
		if (disposers.has(root.host) || !root.host.isConnected) return;
		disposers.set(root.host, hydrate(root));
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
		enterPage();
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
	document.addEventListener('eco:after-swap', enterPage);
	registerRerunScript(scriptId, start);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
	else start();
	return async (host) => hydrateRoot(await load(host));
}

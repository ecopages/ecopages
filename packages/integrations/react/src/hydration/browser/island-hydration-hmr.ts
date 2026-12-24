/**
 * Hot updates of React Island Hosts, which development alone loads through `island-hmr-setup.ts`.
 *
 * @module
 */

import { recoverRefusedImport, registerHmrHandler, watchModuleImport } from '@ecopages/core/dev-client';
import { ISLAND_MODULE_ATTRIBUTE } from '../../bundling/bootstrap-package-paths.ts';
import {
	createIslandTree,
	findComponentById,
	getComponentKey,
	getComponentRef,
	getModuleUrl,
	hydrateTarget,
	resolveComponent,
	type IslandHydrationOptions,
} from './island-hydration.ts';
import type { IslandHmr } from './island-runtime.ts';

/**
 * The URL the document preloads the module of `moduleUrl` at, or `moduleUrl` when it preloads none.
 *
 * @remarks
 * A host names its module without a version, since a host whose markup changed loses its state on a soft reload. The
 * server stamps the version on the preload link of the same module, which is the URL other modules import it at, so
 * importing it there keeps the module one instance.
 */
function findVersionedUrl(moduleUrl: string): string {
	const { pathname } = new URL(moduleUrl, location.href);
	const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')];
	const link = links.findLast(({ href }) => URL.parse(href)?.pathname === pathname);
	return link?.getAttribute('href') ?? moduleUrl;
}

/**
 * Applies a hot-reloaded component module to every live host that names it.
 *
 * @remarks
 * An update that arrives before the first commit of a host is rendered after it.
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
	for (const target of document.querySelectorAll<HTMLElement>(`[data-eco-island][${ISLAND_MODULE_ATTRIBUTE}]`)) {
		if (getModuleUrl(target) !== moduleUrl) continue;
		const componentRef = getComponentRef(target);
		const component = componentRef ? findComponentById(newModule, componentRef) : resolveComponent(newModule, '');
		if (!component) {
			if (!componentRef) continue;
			throw new Error(`[ecopages] The updated module no longer exports island component "${componentRef}".`);
		}
		options.runtimeState.islandComponents[getComponentKey(target)] = component;
		const record = options.runtimeState.hosts.get(target);
		if (!record) {
			hydrateTarget(target, component, options);
			continue;
		}
		const render = () => record.root.render(createIslandTree(target, component, options));
		if (record.hydrated) render();
		else record.onHydrated = render;
	}
}

/**
 * Creates the hot updates of one document.
 *
 * @remarks
 * An update can arrive while a module is on its way, and the import then brings the source before it. The page
 * reloads for that once a host uses the module, not when the import resolves: a navigation may have removed the hosts
 * meanwhile, and the browser keeps the old module for the next host that names it.
 */
export function createIslandHmr(): IslandHmr {
	const pendingChecks = new Map<string, () => void>();
	const updated = new Set<string>();
	return {
		async importModule(options, moduleUrl, isShown) {
			if (!updated.has(moduleUrl) && !pendingChecks.has(moduleUrl)) {
				pendingChecks.set(moduleUrl, watchModuleImport(moduleUrl));
			}
			const url = findVersionedUrl(moduleUrl);
			try {
				return await options.importModule(url);
			} catch (error) {
				if (isShown()) await recoverRefusedImport(url);
				throw error;
			}
		},
		takeUpdates(options, moduleUrl) {
			if (updated.has(moduleUrl)) return;
			updated.add(moduleUrl);
			pendingChecks.get(moduleUrl)?.();
			pendingChecks.delete(moduleUrl);
			registerHmrHandler(moduleUrl, async (url) => {
				updateIslandHosts(options, moduleUrl, await options.importModule(url));
			});
		},
	};
}

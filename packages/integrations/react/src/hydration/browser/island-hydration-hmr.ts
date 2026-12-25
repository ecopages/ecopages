/**
 * Hot updates of React Island Hosts, which development alone loads through `island-hmr-setup.ts`.
 *
 * @module
 */

import {
	readModuleVersion,
	recoverRefusedImport,
	registerHmrHandler,
	watchModuleImport,
} from '@ecopages/core/dev-client';
import { ISLAND_MODULE_ATTRIBUTE } from '../../bundling/bootstrap-package-paths.ts';
import {
	createIslandTree,
	findComponentById,
	getComponentKey,
	getComponentRef,
	getModuleUrl,
	hydrateTarget,
	resolveComponent,
	type IslandComponent,
	type IslandHydrationOptions,
} from './island-hydration.ts';
import type { IslandHmr } from './island-runtime.ts';
import { getPageRoot } from './page-runtime.ts';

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
	const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"][href]')];
	const link = links.findLast(({ href }) => new URL(href).pathname === pathname);
	return link?.getAttribute('href') ?? moduleUrl;
}

/** The component the new version of a module exports for a host that names `componentRef`. */
function findUpdatedComponent(
	newModule: Record<string, unknown>,
	componentRef: string,
): IslandComponent | null | undefined {
	return componentRef ? findComponentById(newModule, componentRef) : resolveComponent(newModule, '');
}

/**
 * Applies a hot-reloaded component module to every live host that names it, and returns whether there was one, or
 * `'partial'` when a React Page holds the document, since the Page can import the module too.
 *
 * @remarks
 * The components kept for later hosts are replaced too, or dropped when the new module no longer exports them, so a
 * host that appears after the update never gets the old one.
 *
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
): boolean | 'partial' {
	const { islandComponents } = options.runtimeState;
	const keyPrefix = `${moduleUrl}#`;
	for (const key of Object.keys(islandComponents)) {
		if (!key.startsWith(keyPrefix)) continue;
		const component = findUpdatedComponent(newModule, key.slice(keyPrefix.length));
		if (component) islandComponents[key] = component;
		else delete islandComponents[key];
	}
	let hasHost = false;
	for (const target of document.querySelectorAll<HTMLElement>(`[data-eco-island][${ISLAND_MODULE_ATTRIBUTE}]`)) {
		if (getModuleUrl(target) !== moduleUrl) continue;
		const componentRef = getComponentRef(target);
		const component = findUpdatedComponent(newModule, componentRef);
		if (!component) {
			if (!componentRef) continue;
			throw new Error(`[ecopages] The updated module no longer exports island component "${componentRef}".`);
		}
		hasHost = true;
		islandComponents[getComponentKey(target)] = component;
		const record = options.runtimeState.hosts.get(target);
		if (!record) {
			hydrateTarget(target, component, options);
			continue;
		}
		const render = () => record.root.render(createIslandTree(target, component, options));
		if (record.hydrated) render();
		else record.onHydrated = render;
	}
	return hasHost && getPageRoot() ? 'partial' : hasHost;
}

/**
 * Creates the hot updates of one document.
 *
 * @remarks
 * An update can arrive while a module is on its way, and the import then brings the source before it. The page reloads
 * for that once a host uses the module. The version in the URL tells, when it has one: {@link registerHmrHandler}
 * compares it. A URL without a version is watched from its first import, since the browser keeps that module for every
 * later host that names it.
 *
 * An update no host takes is declined, so its fallback can reach a Page that imports the module.
 */
export function createIslandHmr(): IslandHmr {
	const checks = new Map<string, () => void>();
	const registered = new Set<string>();
	return {
		async importModule(options, moduleUrl, isShown) {
			const url = findVersionedUrl(moduleUrl);
			const hasVersion = readModuleVersion(url) !== undefined;
			if (!hasVersion && !checks.has(moduleUrl)) checks.set(moduleUrl, watchModuleImport(moduleUrl));
			const module = await options.importModule(url).catch(async (error: unknown) => {
				if (isShown()) await recoverRefusedImport(url);
				throw error;
			});
			if (isShown() && !registered.has(moduleUrl)) {
				registered.add(moduleUrl);
				if (!hasVersion) checks.get(moduleUrl)?.();
				registerHmrHandler(url, async (updateUrl) =>
					updateIslandHosts(options, moduleUrl, await options.importModule(updateUrl)),
				);
			}
			return module;
		},
	};
}

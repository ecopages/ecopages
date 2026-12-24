import { DEV_RECOVER_EVENT } from '../dev-recovery-events.ts';
import { MODULE_VERSION_PARAM, stripModuleUrlQuery } from '../hmr-asset-paths.ts';

/**
 * Applies a hot update of one browser module, given the cache-busted URL of its new version.
 *
 * @remarks
 * Returning `false` declines the update: the module cannot take it in place. When every handler of the module
 * declines, the HMR client applies the events the server sent as the update's fallback, or reloads the page when
 * it sent none.
 *
 * Returning `'partial'` says the handler updated what it owns, such as the Island Hosts of the module, while another
 * part of the page can show the module too. Unless another handler applies the update, the client then applies the
 * fallback as well, when the server sent one, and never reloads.
 *
 * Any other result, including `undefined`, applies the update.
 */
export type HmrHandler = (url: string) => Promise<HmrHandlerResult> | HmrHandlerResult;

export type HmrHandlerResult = boolean | 'partial' | void;

/**
 * The handlers of each module path.
 *
 * @remarks
 * Module state, not a `window` property: the HMR client and every module that registers load this module once
 * from the vendor graph, so they share one map.
 */
const handlersByPath = new Map<string, Set<HmrHandler>>();

/**
 * The path a module URL is keyed by: its pathname, without origin, query or fragment.
 *
 * @remarks
 * The URL of a dev module carries a version or cache-bust query that changes with every edit, and `import.meta.url`
 * is absolute, while an HMR update names the module by its path.
 */
export function toHmrModulePath(moduleUrl: string): string {
	return moduleUrl.startsWith('/')
		? (stripModuleUrlQuery(moduleUrl).split('#')[0] ?? moduleUrl)
		: new URL(moduleUrl).pathname;
}

/** The newest version of each module path that an update no handler took announced. */
const unhandledVersions = new Map<string, number>();

/** The version the URL of a dev module names, or `undefined` when it names none. */
export function readModuleVersion(moduleUrl: string): number | undefined {
	const version = URL.parse(moduleUrl, 'http://localhost')?.searchParams.get(MODULE_VERSION_PARAM);
	return version ? Number(version) : undefined;
}

/** How many updates of each module path the page received. */
const updateCounts = new Map<string, number>();

/** Counts an update of the module at `moduleUrl`, whatever becomes of it; see {@link watchModuleImport}. */
export function recordUpdate(moduleUrl: string): void {
	const modulePath = toHmrModulePath(moduleUrl);
	updateCounts.set(modulePath, (updateCounts.get(modulePath) ?? 0) + 1);
}

/**
 * Starts to watch an import of the module at `moduleUrl`, and returns the check to call once it resolved, which reloads
 * the page, through the recovery script, when an update of the module arrived in between.
 *
 * @remarks
 * For an import whose URL names no version, such as the one an Island Host carries: the answer may hold the source
 * before the update, and nothing in the module says so.
 */
export function watchModuleImport(moduleUrl: string): () => void {
	const modulePath = toHmrModulePath(moduleUrl);
	const before = updateCounts.get(modulePath);
	return () => {
		if (updateCounts.get(modulePath) !== before) window.dispatchEvent(new Event(DEV_RECOVER_EVENT));
	};
}

/** Records that no handler took the update of the module at `moduleUrl`, unless a newer one is recorded. */
export function recordUnhandledUpdate(moduleUrl: string): void {
	const version = readModuleVersion(moduleUrl);
	if (version === undefined) return;
	const modulePath = toHmrModulePath(moduleUrl);
	unhandledVersions.set(modulePath, Math.max(version, unhandledVersions.get(modulePath) ?? version));
}

/**
 * Reloads the page, through the recovery script, when it starts to use the module at `moduleUrl` at an earlier version
 * than an update already brought.
 *
 * @remarks
 * An update can arrive while the page still loads the module: no handler is there yet, so the update is only imported,
 * and the page then runs the version it asked for first. No later event would tell it. Called for each handler that is
 * registered, and by a runtime that takes a module it already has a handler for.
 */
export function reloadIfModuleIsOutdated(moduleUrl: string): void {
	const version = readModuleVersion(moduleUrl);
	const newest = unhandledVersions.get(toHmrModulePath(moduleUrl));
	if (version !== undefined && newest !== undefined && version < newest) {
		window.dispatchEvent(new Event(DEV_RECOVER_EVENT));
	}
}

/**
 * Registers `handler` for the hot updates of the module at `moduleUrl`, and returns the function that removes it.
 *
 * @remarks
 * A module can have several handlers, such as the React runtime that mounted it and the runtime that refreshes
 * its components; each one runs on every update of the module.
 */
export function registerHmrHandler(moduleUrl: string, handler: HmrHandler): () => void {
	reloadIfModuleIsOutdated(moduleUrl);
	const modulePath = toHmrModulePath(moduleUrl);
	let handlers = handlersByPath.get(modulePath);
	if (!handlers) {
		handlers = new Set();
		handlersByPath.set(modulePath, handlers);
	}
	handlers.add(handler);

	return () => {
		const current = handlersByPath.get(modulePath);
		if (!current?.delete(handler) || current.size > 0) return;
		handlersByPath.delete(modulePath);
	};
}

/** Returns the handlers registered for the module at `moduleUrl`, in registration order. */
export function getHmrHandlers(moduleUrl: string): HmrHandler[] {
	return [...(handlersByPath.get(toHmrModulePath(moduleUrl)) ?? [])];
}

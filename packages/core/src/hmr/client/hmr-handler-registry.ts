import { stripModuleUrlQuery } from '../hmr-asset-paths.ts';

/**
 * Applies a hot update of one browser module, given the cache-busted URL of its new version.
 *
 * @remarks
 * Returning `false` declines the update: the module cannot take it in place. When every handler of the module
 * declines, the HMR client applies the events the server sent as the update's fallback, or reloads the page when
 * it sent none. Any other result, including `undefined`, applies the update.
 */
export type HmrHandler = (url: string) => Promise<boolean | void> | boolean | void;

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

/**
 * Registers `handler` for the hot updates of the module at `moduleUrl`, and returns the function that removes it.
 *
 * @remarks
 * A module can have several handlers, such as the React runtime that mounted it and the runtime that refreshes
 * its components; each one runs on every update of the module.
 */
export function registerHmrHandler(moduleUrl: string, handler: HmrHandler): () => void {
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

/** Returns the paths of the modules that have a handler, in the order their first handler was registered. */
export function getHmrHandlerPaths(): string[] {
	return [...handlersByPath.keys()];
}

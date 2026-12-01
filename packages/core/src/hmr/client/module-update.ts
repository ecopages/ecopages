import { isDevTransformModuleUrl, stripModuleUrlQuery, withModuleCacheBust } from '../hmr-asset-paths.ts';
import type { HmrHandler } from './hmr-handler-registry.ts';

export type ApplyModuleUpdateContext = {
	/** The handlers registered for a module path; see {@link registerHmrHandler}. */
	getHandlers: (modulePath: string) => readonly HmrHandler[];
	getActivePageModule?: () => string | undefined;
	reloadCurrentPage: (request: { clearCache: boolean; moduleUrl: string }) => Promise<boolean>;
	importModule: (url: string) => Promise<unknown>;
	waitForSettled: () => Promise<void>;
	reloadPage: () => Promise<void>;
};

export function resolveActiveModuleUrl(handlerPaths: readonly string[], pageModule?: string): string | undefined {
	if (pageModule) {
		const basePath = stripModuleUrlQuery(pageModule);
		if (isDevTransformModuleUrl(basePath)) {
			return basePath;
		}
	}

	for (let index = handlerPaths.length - 1; index >= 0; index -= 1) {
		const handlerPath = handlerPaths[index]!;
		if (isDevTransformModuleUrl(handlerPath)) {
			return handlerPath;
		}
	}

	return handlerPaths[handlerPaths.length - 1];
}

/**
 * @remarks
 * A hot update that cannot be applied leaves the page running stale modules, so every failure path ends in
 * `reloadPage`: a handler or import that throws, an active page module the navigation owner does not reload, and a
 * module without a handler. Thrown errors are still logged.
 */
export async function applyModuleUpdate(
	path: string,
	context: ApplyModuleUpdateContext,
	timestamp?: number,
): Promise<void> {
	const basePath = stripModuleUrlQuery(path);
	const url = withModuleCacheBust(basePath, timestamp);

	await context.waitForSettled();

	try {
		if (await applyHotUpdate(basePath, url, context)) {
			return;
		}
	} catch (error) {
		console.error(`[ecopages] HMR update failed for ${basePath}:`, error);
	}

	await context.reloadPage();
}

/**
 * @remarks
 * Every handler of the module runs, in registration order, with the same URL, so the browser evaluates the new
 * version once.
 */
async function applyHotUpdate(basePath: string, url: string, context: ApplyModuleUpdateContext): Promise<boolean> {
	const handlers = context.getHandlers(basePath);
	if (handlers.length > 0) {
		for (const handler of handlers) await handler(url);
		return true;
	}

	if (isDevTransformModuleUrl(basePath)) {
		const activePageModule = context.getActivePageModule?.();
		const isActivePageModule = activePageModule !== undefined && stripModuleUrlQuery(activePageModule) === basePath;

		if (isActivePageModule) {
			return context.reloadCurrentPage({ clearCache: false, moduleUrl: url });
		}

		await context.importModule(url);
		return true;
	}

	console.warn(`[ecopages] No HMR handler for module update: ${basePath}`);
	return false;
}

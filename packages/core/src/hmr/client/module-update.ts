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
	/** The vendor graph version of the document, which the update URL names so the server can refuse a stale one. */
	graphVersion?: string | null;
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
 * @param applyFallback - Applies the update's fallback events, when the server sent any.
 *
 * @remarks
 * A module whose handlers all decline the update, or that has no handler, takes `applyFallback` when the update has
 * one: the server named those events for the case where the module itself cannot take the update in place.
 *
 * A hot update that cannot be applied leaves the page running stale modules, so every failure path ends in
 * `reloadPage`: a handler, import or fallback that throws, an active page module the navigation owner does not
 * reload, a module whose handlers all decline an update without a fallback, and a module outside the dev transform
 * without a handler. Thrown errors are still logged.
 */
export async function applyModuleUpdate(
	path: string,
	context: ApplyModuleUpdateContext,
	timestamp?: number,
	applyFallback?: () => Promise<void>,
): Promise<void> {
	const basePath = stripModuleUrlQuery(path);
	const url = withModuleCacheBust(basePath, timestamp, context.graphVersion);

	await context.waitForSettled();

	try {
		const outcome = await applyHotUpdate(basePath, url, context, applyFallback !== undefined);
		if (outcome === 'fallback') {
			await applyFallback!();
			return;
		}
		if (outcome === 'applied') {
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
 * version once. The update is applied when one handler applies it.
 */
async function applyHotUpdate(
	basePath: string,
	url: string,
	context: ApplyModuleUpdateContext,
	hasFallback: boolean,
): Promise<'applied' | 'fallback' | 'failed'> {
	const handlers = context.getHandlers(basePath);
	if (handlers.length > 0) {
		let applied = false;
		for (const handler of handlers) {
			if ((await handler(url)) !== false) applied = true;
		}
		if (applied) return 'applied';
		return hasFallback ? 'fallback' : 'failed';
	}

	if (hasFallback) {
		return 'fallback';
	}

	if (isDevTransformModuleUrl(basePath)) {
		const activePageModule = context.getActivePageModule?.();
		const isActivePageModule = activePageModule !== undefined && stripModuleUrlQuery(activePageModule) === basePath;

		if (isActivePageModule) {
			return (await context.reloadCurrentPage({ clearCache: false, moduleUrl: url })) ? 'applied' : 'failed';
		}

		await context.importModule(url);
		return 'applied';
	}

	console.warn(`[ecopages] No HMR handler for module update: ${basePath}`);
	return 'failed';
}

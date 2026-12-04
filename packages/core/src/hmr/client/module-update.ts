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
 * @param applyFallback - Applies the update's fallback events, when the server sent any.
 *
 * @remarks
 * A module whose handlers all decline the update, or that has no handler, takes `applyFallback` when the update has
 * one: the server named those events for the case where the module itself cannot take the update in place.
 *
 * A hot update that cannot be applied leaves the page running stale modules, so every failure path ends in
 * `reloadPage`: a handler, import or fallback that throws, an active page module the navigation owner does not
 * reload, and a module outside the dev transform that no handler applies. Thrown errors are still logged.
 */
export async function applyModuleUpdate(
	path: string,
	context: ApplyModuleUpdateContext,
	timestamp?: number,
	applyFallback?: () => Promise<void>,
): Promise<void> {
	const basePath = stripModuleUrlQuery(path);
	const url = withModuleCacheBust(basePath, timestamp);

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
 * version once. The update is applied when one handler applies it. When every handler declines and the update has
 * no fallback, the module is handled as one without a handler: a module the page does not show, such as a Page
 * module that a fallback of another tab imported, is only evaluated, and the active Page module is reloaded through
 * the navigation runtime, so an unrelated tab never reloads.
 */
async function applyHotUpdate(
	basePath: string,
	url: string,
	context: ApplyModuleUpdateContext,
	hasFallback: boolean,
): Promise<'applied' | 'fallback' | 'failed'> {
	let applied = false;
	for (const handler of context.getHandlers(basePath)) {
		if ((await handler(url)) !== false) applied = true;
	}
	if (applied) return 'applied';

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

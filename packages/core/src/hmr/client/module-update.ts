import {
	isDevTransformModuleUrl,
	stripModuleUrlQuery,
	withGraphVersion,
	withModuleCacheBust,
} from '../hmr-asset-paths.ts';
import type { HmrHandler } from './hmr-handler-registry.ts';

export type ApplyModuleUpdateContext = {
	/** The handlers registered for a module path; see {@link registerHmrHandler}. */
	getHandlers: (modulePath: string) => readonly HmrHandler[];
	getActivePageModule?: () => string | undefined;
	reloadCurrentPage: (request: { clearCache: boolean }) => Promise<boolean>;
	importModule: (url: string) => Promise<unknown>;
	waitForSettled: () => Promise<void>;
	reloadPage: () => Promise<void>;
	/**
	 * Whether the server answers `url` with the build error of its module, which it also reports to the page as an
	 * error message. A hot update whose import fails that way keeps the page, which still runs the last good modules.
	 */
	isBuildError?: (url: string) => Promise<boolean>;
	/** The vendor graph version of the document, which the update URL names so the server can refuse a stale one. */
	graphVersion?: string | null;
};

/**
 * The URL a hot update imports a module at, for the vendor graph the document holds: the one the server issued, which
 * the module's importers import as well, or a cache-busted path for a module the server did not issue one for.
 */
function hotImportUrl(
	basePath: string,
	update: { moduleUrl?: string; timestamp?: number },
	graphVersion?: string | null,
): string {
	const url = update.moduleUrl ?? withModuleCacheBust(basePath, update.timestamp);
	return graphVersion ? withGraphVersion(url, graphVersion) : url;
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
 *
 * The exception is a module the server cannot build: the server reports the error to the page, which shows it, and
 * the page keeps the modules it runs and the state they hold. The next save that builds is a new update.
 */
export async function applyModuleUpdate(
	path: string,
	context: ApplyModuleUpdateContext,
	update: { moduleUrl?: string; timestamp?: number } = {},
	applyFallback?: () => Promise<void>,
): Promise<void> {
	const basePath = stripModuleUrlQuery(path);
	const url = hotImportUrl(basePath, update, context.graphVersion);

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
		if (await context.isBuildError?.(url)) return;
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
			return (await context.reloadCurrentPage({ clearCache: false })) ? 'applied' : 'failed';
		}

		await context.importModule(url);
		return 'applied';
	}

	console.warn(`[ecopages] No HMR handler for module update: ${basePath}`);
	return 'failed';
}

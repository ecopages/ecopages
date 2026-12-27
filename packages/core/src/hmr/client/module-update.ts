import {
	isDevTransformModuleUrl,
	stripModuleUrlQuery,
	withGraphVersion,
	withModuleCacheBust,
} from '../hmr-asset-paths.ts';
import type { HmrHandler, HmrHandlerResult } from './hmr-handler-registry.ts';

export type ApplyModuleUpdateContext = {
	/** The handlers registered for a module path; see {@link registerHmrHandler}. */
	getHandlers: (modulePath: string) => readonly HmrHandler[];
	getActivePageModule?: () => string | undefined;
	reloadCurrentPage: (request: { clearCache: boolean }) => Promise<boolean>;
	importModule: (url: string) => Promise<unknown>;
	waitForSettled: () => Promise<void>;
	reloadPage: () => Promise<void>;
	/** The URL the module has now when the server refuses `url` as outdated, else `undefined`. */
	findCurrentUrl: (url: string) => Promise<string | undefined>;
	/** Whether scripts of the document may still be loading, at the version the document named. */
	isDocumentLoading: () => boolean;
	/** Whether the document is the answer to a request that failed, so it does not name the modules the page needs. */
	isFailedDocument: () => boolean;
	/** Counts an update of a module; see {@link recordUpdate}. */
	recordUpdate: (url: string) => void;
	/** Records an update no handler took; see {@link recordUnhandledUpdate}. */
	recordUnhandledUpdate: (url: string) => void;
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
 * A module whose handlers all decline the update or take part of it, or that has no handler, takes `applyFallback` when
 * the update has one: the server named those events for the case where the module itself cannot take the update in place.
 *
 * A hot update that cannot be applied leaves the page running stale modules, so every failure path ends in
 * `reloadPage`: a handler, import or fallback that throws, an active page module the navigation owner does not
 * reload, a module whose handlers all decline an update without a fallback, and a module outside the dev transform
 * without a handler. Thrown errors are still logged.
 *
 * An update whose URL the server refuses, because the module changed again before the browser asked for it, is applied
 * at the URL the module has now, so a quick second save keeps the state of the page. The event of the second save then
 * names a URL the page already runs.
 *
 * A broken save is not such a failure: the server sends its error and no update, so the page keeps the modules it runs
 * and the state they hold. The next save that builds is a new update.
 */
export async function applyModuleUpdate(
	path: string,
	context: ApplyModuleUpdateContext,
	update: { moduleUrl?: string; timestamp?: number } = {},
	applyFallback?: () => Promise<void>,
): Promise<void> {
	const basePath = stripModuleUrlQuery(path);
	let url = hotImportUrl(basePath, update, context.graphVersion);

	await context.waitForSettled();

	while (true) {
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
			const current = await context.findCurrentUrl(url);
			if (current !== undefined && current !== url) {
				url = current;
				continue;
			}
			console.error(`[ecopages] HMR update failed for ${basePath}:`, error);
		}
		break;
	}

	await context.reloadPage();
}

/**
 * @remarks
 * Every handler of the module runs, in registration order, with the same URL, so the browser evaluates the new
 * version once. The update is applied when one handler applies it. When the best answer is `'partial'`, the fallback
 * updates the rest of the page, and without one there is no rest to update.
 *
 * A module without a handler is one the page does not show, or one it still loads at an earlier version. The update is
 * therefore recorded whatever happens next, a fallback included, and the module says so itself when it registers its
 * handler ({@link recordUnhandledUpdate}), or the import of an Island Host finds that an update came in between
 * ({@link recordUpdate}). While the document loads, an update without a fallback reloads the page. So it does on an
 * error page: the module may be the one the request failed on.
 */
async function applyHotUpdate(
	basePath: string,
	url: string,
	context: ApplyModuleUpdateContext,
	hasFallback: boolean,
): Promise<'applied' | 'fallback' | 'failed'> {
	context.recordUpdate(url);
	const handlers = context.getHandlers(basePath);
	if (handlers.length > 0) {
		const results: HmrHandlerResult[] = [];
		for (const handler of handlers) results.push(await handler(url));
		if (results.some((result) => result !== false && result !== 'partial')) return 'applied';
		if (hasFallback) return 'fallback';
		return results.includes('partial') ? 'applied' : 'failed';
	}

	context.recordUnhandledUpdate(url);

	if (hasFallback) {
		return 'fallback';
	}

	if (isDevTransformModuleUrl(basePath)) {
		const activePageModule = context.getActivePageModule?.();
		const isActivePageModule = activePageModule !== undefined && stripModuleUrlQuery(activePageModule) === basePath;

		if (isActivePageModule) {
			return (await context.reloadCurrentPage({ clearCache: false })) ? 'applied' : 'failed';
		}

		if (context.isDocumentLoading() || context.isFailedDocument()) return 'failed';
		await context.importModule(url);
		return 'applied';
	}

	console.warn(`[ecopages] No HMR handler for module update: ${basePath}`);
	return 'failed';
}

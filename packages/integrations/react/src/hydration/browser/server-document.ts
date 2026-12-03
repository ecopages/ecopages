/**
 * The refetch of the open page's server render that follows a hot update in development.
 *
 * @remarks
 * A hot update changes the page's modules in the browser, while its head, which carries the Page's Dependencies such
 * as the stylesheets discovered from the modules it imports, comes only from the server render. An update applied in
 * place therefore refetches that render and merges its head into the page, as a router's soft navigation does. It is
 * the model of the Next.js App Router, which refetches the server payload of the page after a server change.
 *
 * - **Fresh.** The server sends an update only once it has marked the edit's results dirty, and the refetch bypasses
 *   every cache: the HTTP cache (`no-store`), the page cache ({@link DEV_PAGE_REFETCH_HEADER}) and the navigation
 *   cache, whose entry for the page it drops, so neither a prefetch nor a later navigation serves the old render.
 * - **One per batch, newest wins.** Updates that ask before the refetch starts share it. One that asks later aborts
 *   it and starts another, and every caller gets the outcome of the newest, so an older response never applies.
 * - **Merged by identity.** `prepareNavigationHead` keys head elements by `href` and identity: an unchanged link or
 *   style stays the same node, a new stylesheet loads before the one it replaces goes, a link the render dropped is
 *   removed, and only the scripts the head gains run.
 * - **A failure keeps the page.** A refetch that fails shows its error in the build error overlay and changes
 *   nothing; the next update tries again.
 *
 * @module
 */

import {
	activateScriptsInOrder,
	DEV_PAGE_REFETCH_HEADER,
	invalidateNavigationHtml,
	parseNavigationDocument,
	prepareNavigationHead,
	reportBuildError,
} from '@ecopages/core/client';

/**
 * How a refetch ended: its head `applied`, with the server document; `failed`, with the page left as it was; or
 * `reload`, since the head cannot change in place, such as when a persisted stylesheet would move in the cascade or a
 * new stylesheet fails to load.
 */
export type ServerRenderRefetch =
	{ status: 'applied'; document: Document } | { status: 'failed' } | { status: 'reload' };

type Refetch = {
	controller: AbortController;
	started: boolean;
	outcome: Promise<ServerRenderRefetch | 'superseded'>;
};

let latest: Refetch | undefined;

/**
 * Refetches the server render of the open page and merges its head into the page; see the module notes.
 */
export function refetchServerRender(): Promise<ServerRenderRefetch> {
	if (!latest || latest.started) {
		latest?.controller.abort();
		latest = scheduleRefetch();
	}
	return settle(latest);
}

/**
 * @remarks
 * The refetch starts in a later task, so the updates of one batch that ask meanwhile share it.
 */
function scheduleRefetch(): Refetch {
	const refetch: Refetch = {
		controller: new AbortController(),
		started: false,
		outcome: Promise.resolve('superseded'),
	};
	refetch.outcome = new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
		refetch.started = true;
		return runRefetch(refetch);
	});
	return refetch;
}

async function settle(refetch: Refetch): Promise<ServerRenderRefetch> {
	const outcome = await refetch.outcome;
	if (outcome !== 'superseded' && refetch === latest) return outcome;
	return settle(latest!);
}

async function runRefetch(refetch: Refetch): Promise<ServerRenderRefetch | 'superseded'> {
	const { signal } = refetch.controller;
	try {
		const serverDocument = await fetchServerDocument(signal);
		const update = await prepareNavigationHead(serverDocument);
		if (refetch !== latest) {
			update.cancel();
			return 'superseded';
		}
		if (update.requiresReload) {
			update.cancel();
			return { status: 'reload' };
		}
		update.commit();
		void activateScriptsInOrder(update.scriptActivations);
		return { status: 'applied', document: serverDocument };
	} catch (error) {
		if (refetch !== latest) return 'superseded';
		const message = `[ecopages] The page could not be refetched after the update, so its head is as it was: ${
			error instanceof Error ? error.message : String(error)
		}`;
		console.error(message);
		reportBuildError(message);
		return { status: 'failed' };
	}
}

async function fetchServerDocument(signal: AbortSignal): Promise<Document> {
	const href = window.location.href;
	invalidateNavigationHtml(href);
	const response = await fetch(href, {
		signal,
		cache: 'no-store',
		headers: { accept: 'text/html', [DEV_PAGE_REFETCH_HEADER]: '1' },
	});
	if (!response.ok) {
		throw new Error(`the server answered ${response.status} for ${window.location.pathname}`);
	}
	return parseNavigationDocument(await response.text(), new URL(response.url || href));
}

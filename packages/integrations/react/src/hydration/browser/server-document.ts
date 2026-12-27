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
 * - **One per batch, newest wins.** The updates of one batch of HMR events share one refetch. An update of a newer
 *   batch aborts the refetch of an older one, and every caller gets the outcome of the newest, so an older response
 *   never applies.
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
	getEcoNavigationRuntime,
	invalidateNavigationHtml,
	parseNavigationDocument,
	prepareNavigationHead,
} from '@ecopages/core/client';
import { adoptDocumentNonce } from '@ecopages/core/internal/client';
import { getHmrUpdateBatch, reportBuildError } from '@ecopages/core/dev-client';
import { getPageState, setPageState } from './page-runtime.ts';

/**
 * How a refetch ended: its head `applied`, with the server document, which is also published as the page's server
 * document; `failed`, with the page left as it was; `reload`, since the head cannot change in place, such as when a
 * persisted stylesheet would move in the cascade or a new stylesheet fails to load; or `skipped`, since the visitor
 * left the page, or a navigation away from it began, while it refetched.
 */
export type ServerRenderRefetch =
	{ status: 'applied'; document: Document } | { status: 'failed' } | { status: 'reload' } | { status: 'skipped' };

type Refetch = {
	/** The batch of HMR events whose updates share this refetch; see `getHmrUpdateBatch`. */
	batch: number;
	controller: AbortController;
	outcome: Promise<ServerRenderRefetch | 'superseded'>;
};

let latest: Refetch | undefined;

/**
 * Refetches the server render of the open page and merges its head into the page, once per batch of HMR events; see
 * the module notes.
 *
 * @remarks
 * The server marks the results of a whole batch dirty before it sends any of its events, so every update of a batch
 * sees the same server state and shares one refetch, however late it asks, and gets its outcome. An update of a
 * newer batch aborts the refetch of an older one.
 */
export function refetchServerRender(): Promise<ServerRenderRefetch> {
	const batch = getHmrUpdateBatch();
	if (latest?.batch !== batch) {
		latest?.controller.abort();
		const refetch: Refetch = { batch, controller: new AbortController(), outcome: Promise.resolve('superseded') };
		latest = refetch;
		refetch.outcome = runRefetch(refetch);
	}
	return settle(latest);
}

async function settle(refetch: Refetch): Promise<ServerRenderRefetch> {
	const outcome = await refetch.outcome;
	if (outcome !== 'superseded' && refetch === latest) return outcome;
	return settle(latest!);
}

async function runRefetch(refetch: Refetch): Promise<ServerRenderRefetch | 'superseded'> {
	const { signal } = refetch.controller;
	const href = window.location.href;
	try {
		const serverDocument = await fetchServerDocument(href, signal);
		if (hasLeftPage(href)) return { status: 'skipped' };
		const update = await prepareNavigationHead(
			serverDocument,
			getEcoNavigationRuntime().getOwnerState().persistAttribute,
		);
		if (refetch !== latest) {
			update.cancel();
			return 'superseded';
		}
		if (hasLeftPage(href)) {
			update.cancel();
			return { status: 'skipped' };
		}
		if (update.requiresReload) {
			update.cancel();
			return { status: 'reload' };
		}
		update.commit();
		void activateScriptsInOrder(update.scriptActivations);
		publishServerDocument(serverDocument);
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

/**
 * Whether the visitor left the page refetched at `href`, or a navigation away from it is under way.
 *
 * @remarks
 * The render of `href` would put that page's head on the next one, so the refetch drops it; the navigation brings
 * the next page's head.
 */
function hasLeftPage(href: string): boolean {
	return window.location.href !== href || getEcoNavigationRuntime().hasPendingNavigationTransaction();
}

/**
 * Publishes `serverDocument` as the page's server document, where a Foreign Subtree reads its server HTML.
 *
 * @remarks
 * An edit can change a foreign child's props, which gives its subtree a new key whose HTML only the new render has.
 */
function publishServerDocument(serverDocument: Document): void {
	const page = getPageState();
	if (page) setPageState({ ...page, document: serverDocument });
}

/** An app's own error page can be long; the start of its text names the error. */
const MAX_CAUSE_LENGTH = 1000;

async function fetchServerDocument(href: string, signal: AbortSignal): Promise<Document> {
	invalidateNavigationHtml(href);
	const response = await fetch(href, {
		signal,
		cache: 'no-store',
		headers: { accept: 'text/html', [DEV_PAGE_REFETCH_HEADER]: '1' },
	});
	const html = await response.text();
	const url = new URL(response.url || href);
	if (!response.ok) {
		const { body } = parseNavigationDocument(html, url);
		for (const element of body.querySelectorAll('script, style')) element.remove();
		const cause = body.textContent.trim().slice(0, MAX_CAUSE_LENGTH);
		throw new Error(
			`the server answered ${response.status} for ${window.location.pathname}${cause && `: ${cause}`}`,
		);
	}
	return parseNavigationDocument(adoptDocumentNonce(html, response.headers) ?? html, url);
}

import { createRouter } from '@ecopages/browser-router/client';
import { getEcoNavigationRuntime } from '@ecopages/core/client';

/** Opens `url` as a client navigation, resolving once the new page is on screen. */
export async function navigate(url: string): Promise<void> {
	await createRouter().navigate(url);
}

let reload = Promise.resolve();
let currentReload = new AbortController();

/** Stops a {@link reloadCurrentPage} whose page is not on screen yet. */
export function cancelReload(): void {
	currentReload.abort();
}

/**
 * Renders the current page again from the server, skipping the router's page cache.
 *
 * @remarks
 * The order page uses it after a cart change, so the lines on screen are the ones the store holds. A reload takes the
 * place of one still under way, whose page is already out of date; the router refuses a second one meanwhile. Nothing
 * is reloaded when the visitor is on the way to another page.
 */
export function reloadCurrentPage(): Promise<void> {
	cancelReload();
	currentReload = new AbortController();
	const { signal } = currentReload;
	reload = reload.then(() => runReload(signal));
	return reload;
}

async function runReload(signal: AbortSignal): Promise<void> {
	const runtime = getEcoNavigationRuntime();
	if (signal.aborted || runtime.hasPendingNavigationTransaction()) return;
	const cancel = () => runtime.cancelCurrentNavigationTransaction();
	signal.addEventListener('abort', cancel);
	const handled = await runtime.reloadCurrentPage({ clearCache: true });
	signal.removeEventListener('abort', cancel);
	if (!handled && !signal.aborted && !runtime.hasPendingNavigationTransaction()) window.location.reload();
}

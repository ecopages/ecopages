/**
 * The server render of the open page, which an update applied in place reads in development.
 *
 * @remarks
 * A hot update changes the page's modules in the browser, while its head, which carries the Page's Dependencies such
 * as the stylesheets discovered from the modules it imports, comes only from the server render. An update applied in
 * place therefore fetches that render and applies its head, as a router does on a soft reload.
 *
 * @module
 */

import { activateScriptsInOrder, prepareNavigationHead } from '@ecopages/core/client';

/**
 * Fetches the current URL and parses it.
 *
 * @remarks
 * A response that is not a page, such as a server render error, throws.
 */
export async function fetchServerDocument(): Promise<Document> {
	const response = await fetch(window.location.href, { headers: { accept: 'text/html' }, cache: 'no-store' });
	if (!response.ok) {
		throw new Error(`The server answered ${response.status} for ${window.location.pathname}`);
	}
	return new DOMParser().parseFromString(await response.text(), 'text/html');
}

/**
 * Applies the head of `serverDocument` to the page, and returns `false`, changing nothing, when only a reload can.
 *
 * @remarks
 * The head changes as on a client navigation, through `prepareNavigationHead`: new stylesheets load before they
 * apply, removed ones go, and a script the head gains runs, in order. Unlike a navigation, no script the page already
 * has runs again, `data-eco-rerun` ones included, since the page was not replaced. The head cannot change in place
 * when a persisted stylesheet would move in the cascade or a new stylesheet fails to load.
 */
export async function applyServerHead(serverDocument: Document): Promise<boolean> {
	const update = await prepareNavigationHead(serverDocument);
	if (update.requiresReload) {
		update.cancel();
		return false;
	}
	update.commit();
	void activateScriptsInOrder(update.scriptActivations);
	return true;
}

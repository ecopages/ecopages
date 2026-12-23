import { test, expect } from '../../app-fixture';
import { holdOnce, moveVendorGraph, readBrowserBuild, readBuildOf } from './browser-build.dev-helpers';

/**
 * @remarks
 * The HMR client is how a document learns that its graph moved. A document whose HMR client script is still on the
 * wire when the graph commits gets the refusal for it, never connects and is never told. The recovery script the
 * server puts ahead of the HMR client sees the refused script, asks the server for the current version and reloads the
 * document, so it ends on the current graph without a manual reload.
 *
 * The held request is intercepted once: the document the recovery reloads to must load its own HMR client, connect to
 * the socket and hydrate.
 */
test('a document whose HMR client entry is refused after a commit is reloaded onto the new graph', async ({
	page,
	request,
}) => {
	const before = await readBuildOf(request);
	expect(before).toBeTruthy();
	const hmrEntry = /\/assets\/vendors\/[^?]*hmr-runtime[^?]*\.js/u;
	const connected = page.waitForEvent('console', { predicate: (message) => /HMR Connected/u.test(message.text()) });
	const heldEntry = holdOnce(page, hmrEntry);
	await page.goto('/identity/provider', { waitUntil: 'commit' });
	const release = await heldEntry;

	const after = await moveVendorGraph(request, before);
	expect(await release(), 'the held file belongs to the graph before the move').toBe(409);

	await expect.poll(() => readBrowserBuild(page), { timeout: 15_000 }).toBe(after);
	await connected;
	await expect(page.locator('body[data-eco-hydrated]')).toBeAttached();
});

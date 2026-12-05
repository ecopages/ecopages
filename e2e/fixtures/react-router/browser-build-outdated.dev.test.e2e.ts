import type { Page } from '@playwright/test';
import { test, expect } from '../../app-fixture';

/**
 * @remarks
 * A document that holds the files of an earlier vendor graph must never load a file of the new one: a Browser Runtime
 * such as the router can have moved into a new chunk, and the file would run it a second time. The server refuses
 * such a request with `409`. The document's HMR socket is held back, so the `reload` that the commit broadcasts does not
 * reach it and the refusal is all that protects it.
 *
 * `/identity/provider` imports only the package root, which the vendor build emits with the package's shared module
 * inlined. `/identity` also imports `./hooks`, so the build that adds it moves the shared module to its own file and
 * changes the root file the first page loaded: the vendor graph moves to a new version.
 */
const readBrowserBuild = (page: Page) => page.locator('meta[name="eco-browser-build"]').getAttribute('content');

type Outcome = { loaded: boolean; error: string | null };

const tryImport = (page: Page, url: string): Promise<Outcome> =>
	page.evaluate(async (target): Promise<Outcome> => {
		try {
			await import(/* @vite-ignore */ target);
			return { loaded: true, error: null };
		} catch (error) {
			return { loaded: false, error: String(error) };
		}
	}, url);

test('a document of an earlier vendor graph is refused every file of the new one', async ({ page, request }) => {
	await page.routeWebSocket(/\/_hmr/, () => {});
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	const statuses: number[] = [];
	page.on('response', (response) => {
		if (response.url().includes('/assets/') && response.status() === 409) statuses.push(response.status());
	});

	await page.goto('/identity/provider');
	const renderedAt = await readBrowserBuild(page);
	expect(renderedAt).toBeTruthy();
	const identityHtml = await (await request.get('/identity')).text();
	expect(await readBrowserBuild(page)).toBe(renderedAt);

	const vendorUrl = await page.evaluate(
		() =>
			performance
				.getEntriesByType('resource')
				.map((entry) => entry.name)
				.find((name) => /\/assets\/vendors\/(?!.*hmr-runtime)[^?]*\?.*g=/u.test(name)) ?? null,
	);
	expect(vendorUrl, 'the document loaded a vendor file stamped with its graph version').not.toBeNull();
	const moduleUrl = new URL(
		/src="([^"]*\/assets\/__eco_dev__\/[^"?]+\.js)[^"]*"/u.exec(identityHtml)?.[1] ?? '',
		page.url(),
	);
	moduleUrl.searchParams.set('g', renderedAt ?? '');
	moduleUrl.searchParams.set('probe', 'dynamic');

	const dynamic = await tryImport(page, moduleUrl.href);
	const refetched = await page.evaluate(async (url) => (await fetch(url)).status, vendorUrl!);
	await page.evaluate((url) => {
		const script = document.createElement('script');
		script.type = 'module';
		script.textContent = `import { providerContext } from ${JSON.stringify(url)};\nwindow.__evaluatedAfterMove = providerContext;`;
		document.head.append(script);
	}, `${vendorUrl!}&static=1`);
	await expect.poll(() => statuses.length).toBeGreaterThanOrEqual(3);

	expect(dynamic.loaded, 'a dynamic import of a module after the commit').toBe(false);
	expect(refetched, 'a vendor file fetched after the commit by a response selected before it').toBe(409);
	expect(await page.evaluate(() => '__evaluatedAfterMove' in window)).toBe(false);
	expect(errors.filter((message) => /does not provide an export/u.test(message))).toEqual([]);
});

/**
 * @remarks
 * The HMR client is how a document learns that its graph moved. A document whose HMR client script is still on the
 * wire when the graph commits would get the refusal for that script, never connect and never be told. The refusal of
 * the HMR client's script is a script that reloads the document, so the document ends on the current graph without
 * a manual reload.
 */
test('a document whose HMR client loads after a commit is reloaded onto the new graph', async ({ page, request }) => {
	const before = /<meta name="eco-browser-build" content="([^"]+)"/u.exec(
		await (await request.get('/identity/provider')).text(),
	)?.[1];
	expect(before).toBeTruthy();

	const held = Promise.withResolvers<() => Promise<void>>();
	await page.route(/\/assets\/vendors\/[^?]*hmr-runtime[^?]*\.js/u, async (route) => {
		held.resolve(() => route.continue());
	});
	await page.goto('/identity/provider', { waitUntil: 'commit' });
	const release = await held.promise;

	await request.get('/identity');
	const after = /<meta name="eco-browser-build" content="([^"]+)"/u.exec(
		await (await request.get('/identity/provider')).text(),
	)?.[1];
	expect(after, 'the vendor graph moved while the HMR client script was held').not.toBe(before);
	await release();

	await expect.poll(() => readBrowserBuild(page), { timeout: 15_000 }).toBe(after);
});

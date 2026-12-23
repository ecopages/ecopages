import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../../app-fixture';
import { holdOnce, moveVendorGraph, readBrowserBuild, readBuildOf } from './browser-build.dev-helpers';

/** The files the HMR client of the document imports, which the document's graph holds beside its entry. */
async function hmrClientImports(request: APIRequestContext): Promise<{ entry: string; chunks: string[] }> {
	const html = await (await request.get('/identity/provider')).text();
	const entry = /src="([^"]*\/assets\/vendors\/[^"?]*hmr-runtime[^"?]*\.js)\?[^"]*"/u.exec(html)?.[1] ?? '';
	const body = entry === '' ? '' : await (await request.get(`${entry}?g=${await readBuildOf(request)}`)).text();
	const chunks = [...body.matchAll(/from\s*["']\.\/([^"'?]+\.js)\?g=[^"']+["']/gu)].map((match) => match[1]!);
	return { entry, chunks };
}

/**
 * @remarks
 * A refusal can come from the HMR client's entry, which `browser-build-outdated-entry` covers, or from any module of
 * its graph, such as a shared chunk. `error` reaches the script element in both cases, so the recovery script reloads
 * the document here too.
 */
test('a document whose HMR client imports a refused shared chunk is reloaded onto the new graph', async ({
	page,
	request,
	browserName,
}) => {
	test.skip(browserName !== 'chromium', 'the error event of a nested module refusal is asserted on Chromium');
	const before = await readBuildOf(request);
	const { chunks } = await hmrClientImports(request);
	expect(chunks.length, 'the HMR client imports a shared chunk, so the refusal is not the entry').toBeGreaterThan(0);
	const chunk = new RegExp(`/assets/vendors/${chunks[0]!.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u');
	const connected = page.waitForEvent('console', { predicate: (message) => /HMR Connected/u.test(message.text()) });
	const heldChunk = holdOnce(page, chunk);
	await page.goto('/identity/provider', { waitUntil: 'commit' });
	const release = await heldChunk;

	const after = await moveVendorGraph(request, before);
	expect(await release(), 'the held file belongs to the graph before the move').toBe(409);

	await expect.poll(() => readBrowserBuild(page), { timeout: 15_000 }).toBe(after);
	await connected;
	await expect(page.locator('body[data-eco-hydrated]')).toBeAttached();
});

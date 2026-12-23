import { readFileSync } from 'node:fs';
import { freshConnection } from '../../base-test.ts';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from '../../app-fixture';
import { watchForDocumentReload } from '../../utils/document-reload';
import { trackHmrBatches, waitForHmrConnected } from '../../utils/hmr';
import { gotoAndWait } from '../../utils/test-helpers';

test.describe('HMR E2E PostCSS', () => {
	/** The source of each stylesheet a test edits, by absolute path. */
	const originals = new Map<string, string>();
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeEach(({ page }) => {
		originals.clear();
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	test.afterEach(() => saveAndAwaitBatch(originals));

	test('should hot-update processor-owned CSS without a full page reload', async ({ page, app }) => {
		const testCssFile = path.join(app.dir, 'src/pages/postcss-hmr.css');
		const originalCss = readFileSync(testCssFile, 'utf-8');
		originals.set(testCssFile, originalCss);
		const title = page.locator('.postcss-title').first();

		await Promise.all([waitForHmrConnected(page), gotoAndWait(page, '/postcss-hmr')]);
		await expect(title).toBeVisible();

		const initialColor = await title.evaluate((el) => getComputedStyle(el).color);
		expect(initialColor).toBeTruthy();
		const expectNoReload = await watchForDocumentReload(page);

		const modifiedCss = originalCss.replace('.postcss-title {', '.postcss-title {\n\tcolor: rgb(255, 0, 0);');

		await writeFile(testCssFile, modifiedCss, { flush: true });

		await expect
			.poll(async () => title.evaluate((el) => getComputedStyle(el).color), { timeout: 10000 })
			.toBe('rgb(255, 0, 0)');

		await expectNoReload();
	});

	test('serves the fonts a package stylesheet imported by processor-owned CSS names, after an edit', async ({
		page,
		app,
	}) => {
		const testCssFile = path.join(app.dir, 'src/pages/postcss-hmr.css');
		const originalCss = readFileSync(testCssFile, 'utf-8');
		originals.set(testCssFile, originalCss);
		const stylesheetUrl = async () =>
			new URL(
				await page
					.locator('link[rel="stylesheet"][href*="postcss-hmr"]')
					.first()
					.getAttribute('href')
					.then(String),
				page.url(),
			);

		await Promise.all([waitForHmrConnected(page), gotoAndWait(page, '/postcss-hmr')]);

		await writeFile(testCssFile, `${originalCss}\n.postcss-edited { color: red; }\n`, { flush: true });

		let css = '';
		await expect
			.poll(
				async () => {
					const url = await stylesheetUrl();
					url.search = '';
					css = await (await page.request.get(url.href, freshConnection)).text();
					return css.includes('.postcss-edited');
				},
				{ timeout: 10000 },
			)
			.toBe(true);

		const fontReference = /url\(["']?([^"')]+\.woff2)["']?\)/.exec(css)?.[1];
		expect(fontReference).toBeDefined();
		const fontResponse = await page.request.get(
			new URL(fontReference!, await stylesheetUrl()).href,
			freshConnection,
		);
		expect(fontResponse.status()).toBe(200);
	});

	test('refreshes only the link of the saved stylesheet when two share a file name', async ({ page, app }) => {
		const savedCssFile = path.join(app.dir, 'src/pages/postcss-twins/a/style.css');
		const originalCss = readFileSync(savedCssFile, 'utf-8');
		originals.set(savedCssFile, originalCss);
		const linkHref = (twin: 'a' | 'b') =>
			page.locator(`link[rel="stylesheet"][href*="postcss-twins/${twin}/style.css"]`).getAttribute('href');

		await Promise.all([waitForHmrConnected(page), gotoAndWait(page, '/postcss-twins')]);
		const otherHref = await linkHref('b');
		expect(otherHref).not.toContain('t=');

		await writeFile(savedCssFile, originalCss.replace('font-weight: 700;', 'color: rgb(255, 0, 0);'), {
			flush: true,
		});

		await expect
			.poll(async () => page.locator('.twin-a').evaluate((el) => getComputedStyle(el).color), {
				timeout: 10000,
			})
			.toBe('rgb(255, 0, 0)');
		expect(await linkHref('a')).toContain('t=');
		expect(await linkHref('b')).toBe(otherHref);
	});
});

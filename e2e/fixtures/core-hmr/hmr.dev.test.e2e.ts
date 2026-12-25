import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from '../../app-fixture';
import { trackHmrBatches } from '../../utils/hmr';
import { BUILD_ERROR_OVERLAY_ID } from '../../../packages/core/src/hmr/client/build-error-overlay.ts';

async function readMainTitleColor(page: Page) {
	return page.evaluate(() => {
		const element = document.querySelector('.main-title');
		if (!(element instanceof HTMLElement)) {
			return '';
		}

		return getComputedStyle(element).color;
	});
}

test.describe('HMR E2E', () => {
	/** The source of each file a test edits, by absolute path, or `null` for one it creates. */
	const originals = new Map<string, string | null>();
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeEach(({ page }) => {
		originals.clear();
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	test.afterEach(() => saveAndAwaitBatch(originals));

	test('should fall back to a full page reload when raw CSS file changes', async ({ page, app }) => {
		const testCssFile = path.join(app.dir, 'src/pages/index.css');
		const originalCss = readFileSync(testCssFile, 'utf-8');
		const title = page.locator('.main-title').first();
		originals.set(testCssFile, originalCss);

		await page.goto('/', { waitUntil: 'domcontentloaded' });
		await expect(title).toBeVisible();
		await expect.poll(async () => readMainTitleColor(page), { timeout: 10_000 }).not.toBe('');

		const initialColor = await readMainTitleColor(page);
		expect(initialColor).toBeTruthy();

		const modifiedCss = originalCss.replace('.main-title {', '.main-title {\n\tcolor: rgb(255, 0, 0);');
		const reloadPromise = page.waitForEvent('framenavigated', {
			predicate: (frame) => frame === page.mainFrame(),
			timeout: 10000,
		});

		await writeFile(testCssFile, modifiedCss, { flush: true });

		await reloadPromise;
		await page.waitForLoadState('domcontentloaded');
		await expect(title).toBeVisible();

		await expect.poll(async () => readMainTitleColor(page), { timeout: 10000 }).toBe('rgb(255, 0, 0)');
	});

	test('should fail a route file that exports no Page, and serve it once the file is fixed without a restart', async ({
		app,
		request,
	}) => {
		const routeFile = path.join(app.dir, 'src/pages/not-a-page.ts');

		try {
			await writeFile(routeFile, `export default function helper() {\n\treturn 'not a page';\n}\n`, {
				flush: true,
			});

			await expect.poll(async () => (await request.get('/not-a-page')).status(), { timeout: 15_000 }).toBe(500);

			expect(await (await request.get('/not-a-page')).text()).toContain('does not default-export a Page');

			await writeFile(
				routeFile,
				`import { eco } from '@ecopages/core';\n\nexport default eco.page({ render: () => '<main id="fixed">fixed</main>' });\n`,
				{ flush: true },
			);

			await expect.poll(async () => (await request.get('/not-a-page')).status(), { timeout: 15_000 }).toBe(200);
			expect(await (await request.get('/not-a-page')).text()).toContain('id="fixed"');
		} finally {
			await rm(routeFile, { force: true });
		}
		await expect.poll(async () => (await request.get('/not-a-page')).status(), { timeout: 15_000 }).toBe(404);
	});

	test('links a named import of a .cjs module, and serves two modules that differ only in their extension', async ({
		page,
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const modules: string[] = [];
		page.on('response', (response) => {
			if (/\/lib\/dev-module-urls\/twin\.tsx?\?/u.test(response.url())) modules.push(response.url());
		});

		await page.goto('/dev-module-urls', { waitUntil: 'domcontentloaded' });

		await expect(page.getByTestId('dev-module-urls')).toHaveText('hello hello ts tsx');
		expect(errors).toEqual([]);
		expect(modules.map((url) => new URL(url).pathname).sort()).toEqual([
			'/assets/__eco_dev__/lib/dev-module-urls/twin.ts',
			'/assets/__eco_dev__/lib/dev-module-urls/twin.tsx',
		]);
	});

	test('shows the build error of a script whose last good code imports a name its module dropped, and recovers with the fix', async ({
		page,
		app,
	}) => {
		const reader = path.join(app.dir, 'src/lib/dropped-export/reader.script.ts');
		const numbers = path.join(app.dir, 'src/lib/dropped-export/numbers.ts');
		const readerSource = readFileSync(reader, 'utf-8');
		originals.set(reader, readerSource).set(numbers, readFileSync(numbers, 'utf-8'));
		const output = page.getByTestId('dropped-export');
		const overlay = page.locator(`#${BUILD_ERROR_OVERLAY_ID}`);

		await page.goto('/dropped-export');
		await expect(output).toHaveText('count 1');

		await writeFile(reader, 'const output = ;\n', { flush: true });
		await expect(overlay).toContainText('reader.script.ts', { timeout: 15_000 });
		await expect(output).toHaveText('count 1');

		await writeFile(numbers, 'export const total = 10;\n', { flush: true });
		await expect(output).toHaveText('', { timeout: 15_000 });
		await expect(overlay).toContainText('reader.script.ts', { timeout: 15_000 });

		const fixed = readerSource.replaceAll('count', 'total');
		await writeFile(reader, fixed, { flush: true });
		await expect(output).toHaveText('total 10', { timeout: 15_000 });
		await expect(overlay).toHaveCount(0);
	});

	test('keeps the last good script while it imports a file that does not exist, and recovers once the file does', async ({
		page,
		app,
	}) => {
		const reader = path.join(app.dir, 'src/lib/dropped-export/reader.script.ts');
		const missing = path.join(app.dir, 'src/lib/dropped-export/late.ts');
		const readerSource = readFileSync(reader, 'utf-8');
		originals.set(reader, readerSource).set(missing, null);
		const output = page.getByTestId('dropped-export');
		const overlay = page.locator(`#${BUILD_ERROR_OVERLAY_ID}`);

		await page.goto('/dropped-export');
		await expect(output).toHaveText('count 1');

		await writeFile(reader, readerSource.replace('./numbers.ts', './late.ts'), { flush: true });
		await expect(overlay).toContainText('Could not resolve "./late.ts"', { timeout: 15_000 });
		await page.reload();
		await expect(output).toHaveText('count 1');
		await expect(overlay).toContainText('Could not resolve "./late.ts"', { timeout: 15_000 });

		await writeFile(missing, 'export const count = 7;\n', { flush: true });
		await expect(output).toHaveText('count 7', { timeout: 15_000 });
		await expect(overlay).toHaveCount(0);
	});

	/**
	 * @remarks
	 * The page under test has no HMR socket, so a second tab saves the file and puts it back, and waits for the update of
	 * both.
	 */
	test('reloads a page no update reached once, when it runs an import() of a module saved since', async ({
		page,
		app,
		context,
	}) => {
		const panel = path.join(app.dir, 'src/lib/late-import/panel.ts');
		const original = readFileSync(panel, 'utf-8');
		const button = page.getByTestId('late-import');
		await page.routeWebSocket(/\/_hmr/u, () => {});
		const connected = await context.newPage();
		const saveFromConnected = trackHmrBatches(connected);

		await page.goto('/late-import');
		await expect(button).toHaveAttribute('data-ready', 'true');
		await connected.goto('/late-import');
		await expect(connected.getByTestId('late-import')).toHaveAttribute('data-ready', 'true');

		try {
			await saveFromConnected([[panel, "export const label = 'second';\n"]]);
			let loads = 0;
			page.on('load', () => (loads += 1));

			await button.click();

			await expect.poll(() => loads, { timeout: 15_000 }).toBe(1);
			await expect(button).toHaveAttribute('data-ready', 'true');
			await button.click();
			await expect(button).toHaveText('second');
			expect(loads).toBe(1);
		} finally {
			await saveFromConnected([[panel, original]]);
		}
	});

	/**
	 * @remarks
	 * Chrome loses a transition only when the Dev Client's imports end after the stylesheets, so one navigation can pass
	 * by luck.
	 */
	test('runs the cross-document view transition of every navigation', async ({ page }) => {
		await page.addInitScript(() => {
			addEventListener('pagereveal', (event) => {
				document.documentElement.dataset.transition = String(event.viewTransition !== null);
			});
		});
		await page.goto('/view-transition');

		for (const name of ['first', 'second', 'first', 'second', 'first', 'second']) {
			await page.getByRole('link', { name }).click();
			await page.waitForURL((url) => url.search === `?${name}`);
			await expect(page.locator('html')).toHaveAttribute('data-transition', 'true');
		}
	});
});

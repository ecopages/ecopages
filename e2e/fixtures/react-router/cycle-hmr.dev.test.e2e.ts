import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../app-fixture';
import { waitForHmrConnected } from '../../utils/hmr';

/**
 * @remarks
 * The Page and its barrel import each other. Whichever of them an edit changes, the browser must hold one instance of
 * the Page: the URL a hot update imports and the URL the barrel and the soft reload import are one, because a module's
 * version is the generation in which anything in its import closure last changed, and a cycle has one. The Page
 * counts its evaluations in `data-cycle-evaluations`, so a second instance shows as a count an edit does not explain.
 */
const evaluations = (page: Page) =>
	page.evaluate(() => Number(document.documentElement.dataset.cycleEvaluations ?? '0'));

test.describe('an import cycle between a Page and its barrel', () => {
	test.describe.configure({ mode: 'serial' });
	let barrelFile = '';
	let pageFile = '';
	let originalBarrel = '';
	let originalPage = '';

	test.beforeAll(({ app }) => {
		barrelFile = path.join(app.dir, 'src/lib/cycle-barrel.ts');
		pageFile = path.join(app.dir, 'src/pages/cycle/index.tsx');
		originalBarrel = fs.readFileSync(barrelFile, 'utf-8');
		originalPage = fs.readFileSync(pageFile, 'utf-8');
	});

	test.afterAll(() => {
		fs.writeFileSync(barrelFile, originalBarrel, 'utf-8');
		fs.writeFileSync(pageFile, originalPage, 'utf-8');
	});

	test('evaluates the Page once more for each edit of the barrel and of the Page', async ({ page }) => {
		const connected = waitForHmrConnected(page);
		await page.goto('/cycle');
		await connected;
		await expect(page.locator('body[data-eco-hydrated]')).toBeAttached();
		await expect(page.getByRole('heading')).toHaveText('barrel:cycle-page');
		const initial = await evaluations(page);
		expect(initial).toBe(1);

		fs.writeFileSync(barrelFile, originalBarrel.replace('barrel:', 'barrel-one:'), 'utf-8');
		await expect(page.getByRole('heading')).toHaveText('barrel-one:cycle-page', { timeout: 20_000 });
		await expect.poll(() => evaluations(page)).toBe(initial + 1);

		fs.writeFileSync(pageFile, originalPage.replace("'cycle-page'", "'cycle-page-two'"), 'utf-8');
		await expect(page.getByRole('heading')).toHaveText('barrel-one:cycle-page-two', { timeout: 20_000 });
		await expect.poll(() => evaluations(page)).toBe(initial + 2);
	});
});

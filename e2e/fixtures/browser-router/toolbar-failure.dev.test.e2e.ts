import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from '../../app-fixture';
import { waitForHmrConnected } from '../../utils/hmr';

test.use({
	appOptions: {
		source: 'e2e/fixtures/browser-router',
		configFile: 'eco.config.broken-toolbar.ts',
	},
});

test('A toolbar package that fails to build leaves HMR on', async ({ page, app }) => {
	const heading = page.getByRole('heading', { name: 'Home', exact: true });
	await Promise.all([waitForHmrConnected(page), page.goto('/')]);
	await expect(heading).toBeVisible();
	const output = app.getServerOutput();
	expect(output).toContain('Could not bundle the Dev Toolbar');
	expect(output).toContain('broken-toolbar.mjs');
	expect(output).toContain('PARSE_ERROR');
	await expect(page.locator('script[src*="broken-toolbar"]')).toHaveCount(0);

	await page.evaluate(() => document.documentElement.setAttribute('data-e2e-document', 'kept'));
	const file = path.join(app.dir, 'src/pages/index.kita.tsx');
	const original = await readFile(file, 'utf8');
	try {
		await writeFile(file, original.replace('<h1>Home</h1>', '<h1>Home after save</h1>'), { flush: true });
		await expect(page.getByRole('heading', { name: 'Home after save', exact: true })).toBeVisible();
		await expect(page.locator('html')).toHaveAttribute('data-e2e-document', 'kept');
	} finally {
		await writeFile(file, original, { flush: true });
	}
});

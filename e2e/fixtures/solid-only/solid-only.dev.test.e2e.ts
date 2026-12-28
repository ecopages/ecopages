import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { trackHmrBatches } from '../../utils/hmr.ts';

type Edit = (file: string, from: string, to: string) => Promise<void>;

const devTest = test.extend<{ edit: Edit }>({
	edit: async ({ app, page }, use) => {
		const save = trackHmrBatches(page);
		const originals = new Map<string, string>();
		await use(async (name, from, to) => {
			const file = path.join(app.dir, 'src', name);
			const source = readFileSync(file, 'utf8');
			if (!originals.has(file)) originals.set(file, source);
			expect(source).toContain(from);
			await save([[file, source.replace(from, to)]]);
		});
		await save(originals);
	},
});

test('leaves the JSX of the Dev Toolbar, which names another runtime, to that runtime', async ({ page }) => {
	const reports = collectReports(page);

	await page.goto('/');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);

	await expect(page.locator('eco-dev-toolbar').getByRole('button').first()).toBeAttached();
	expect(reports).toEqual([]);
});

devTest('shows an edit of a Solid MDX Page and keeps embedded Solid components hydrated', async ({ page, edit }) => {
	const reports = collectReports(page);

	await page.goto('/guide/');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);

	await edit('pages/guide.mdx', '# Solid MDX Guide', '# Updated MDX Guide');

	await expect(page.getByRole('heading', { level: 1, name: 'Updated MDX Guide' })).toBeVisible();
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);
	await page.getByTestId('mdx-counter').click();
	await expect(page.getByTestId('mdx-counter')).toHaveText('mdx-counter: 1');
	expect(reports).toEqual([]);
});

devTest('shows an edit of an imported Solid MDX component with overrides', async ({ page, edit }) => {
	const reports = collectReports(page);

	await page.goto('/mdx-overrides/');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);

	await edit('components/note.mdx', '# Imported Note', '# Edited Note');

	await expect(page.getByTestId('override-heading')).toHaveText('Edited Note (0)');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);
	await page.getByTestId('override-heading').click();
	await expect(page.getByTestId('override-heading')).toHaveText('Edited Note (1)');
	expect(reports).toEqual([]);
});

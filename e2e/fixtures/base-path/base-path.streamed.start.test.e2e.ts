import { expect, test } from '../../app-fixture';

test.describe('A streamed Kita Page under ecopages start', () => {
	test('shows each fallback until its content arrives', async ({ page, request }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const gate = `gate-${crypto.randomUUID()}`;
		const release = (name: string) => request.get(`/sub/release?gate=${gate}&name=${name}`);

		await page.goto(`/sub/streamed/?gate=${gate}`, { waitUntil: 'commit' });

		await expect(page.getByTestId('first-fallback')).toBeVisible();
		await expect(page.getByTestId('first')).toHaveCount(0);
		await release('first');
		await expect(page.getByTestId('first')).toHaveText('first content');
		await expect(page.getByTestId('first-fallback')).toHaveCount(0);

		await release('inner');
		await expect(page.getByTestId('outer-fallback')).toBeVisible();
		await release('outer');
		await expect(page.getByTestId('outer').getByTestId('inner')).toHaveText('inner content');

		await release('rows');
		await expect(page.locator('[data-testid="rows"] > tr > td')).toHaveText('42');
		await release('lazy');
		await expect(page.getByTestId('lazy')).toHaveAttribute('data-eco-trigger', /.+/);
		await expect(page.locator('body')).not.toHaveAttribute('data-lazy-late-script', 'ran');
		await expect(async () => {
			await page.getByTestId('lazy').click();
			await expect(page.locator('body')).toHaveAttribute('data-lazy-late-script', 'ran', { timeout: 500 });
		}).toPass();

		await expect(page.locator('[data-testid$="-fallback"], template[data-sr]')).toHaveCount(0);
		expect(errors).toEqual([]);
	});
});

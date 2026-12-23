import { expect, test } from '../../app-fixture.ts';
import { watchCspViolations } from '../../utils/csp-violations.ts';

test.describe('Pages with `stream: true` under `ecopages dev`', () => {
	test('shows the content under a policy that allows scripts by nonce', async ({ page }) => {
		const readViolations = await watchCspViolations(page);

		const response = await page.goto('/nonce/');

		expect(response!.headers()['content-security-policy']).toContain("'nonce-");
		await expect(page.getByTestId('nonce-content')).toBeVisible();
		await expect(page.getByText('Loading')).toHaveCount(0);
		await page.waitForLoadState('load');
		expect(await readViolations()).toEqual([]);
	});

	test('answers 404 when the Page throws NotFound', async ({ request }) => {
		const response = await request.get('/missing/');

		expect(response.status()).toBe(404);
		expect(await response.text()).toContain('No such report');
	});
});

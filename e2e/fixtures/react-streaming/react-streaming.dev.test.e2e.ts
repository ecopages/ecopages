import { expect, test } from '../../app-fixture.ts';
import { watchCspViolations } from '../../utils/csp-violations.ts';
import { waitForReactHydration } from '../../utils/react-hydration.ts';

test.describe('React Pages with `stream: true` under `ecopages dev`', () => {
	test('retries a boundary that failed on the server in the browser', async ({ page }) => {
		const response = await page.goto('/report/?failing=1');

		const html = await response!.text();
		expect(html).toContain('data-testid="failing-fallback"');
		expect(html).not.toContain('data-testid="failing"');

		await expect(page.getByTestId('failing')).toHaveText('Retried content');
		await expect(page.getByTestId('first')).toBeVisible();
		const counter = page.getByTestId('late-counter');
		await waitForReactHydration(counter);
		await counter.click();
		await expect(counter).toHaveText('1');
	});

	test('answers 404 when the Page throws NotFound', async ({ request }) => {
		const response = await request.get('/missing/');

		expect(response.status()).toBe(404);
		expect(await response.text()).toContain('No such report');
	});

	test('hydrates under a policy that allows scripts by nonce', async ({ page }) => {
		const readViolations = await watchCspViolations(page);

		const response = await page.goto('/nonce/');

		expect(response!.headers()['content-security-policy']).toContain("'nonce-");
		await expect(page.getByTestId('form-content')).toBeVisible();
		const send = page.getByRole('button', { name: 'Send' });
		await waitForReactHydration(send);
		await send.click();
		await expect(page.getByTestId('sent')).toHaveText('Sent Ada');
		expect(await readViolations()).toEqual([]);
	});
});

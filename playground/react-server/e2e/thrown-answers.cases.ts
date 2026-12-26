import { expect, test } from '../../../e2e/app-fixture.ts';
import { hydrate, watch } from './helpers';

/** A redirect and a 404 thrown by a component inside a server component, in development and production. */
export function defineThrownAnswerCases(): void {
	for (const path of ['/orders', '/orders-streamed']) {
		test(`a server component answers with a redirect or a 404 on ${path}`, async ({ request }) => {
			const moved = await request.get(`${path}/old-7/`, { maxRedirects: 0 });
			expect(moved.status()).toBe(307);
			expect(moved.headers().location).toBe('../7/');
			const missing = await request.get(`${path}/nothing/`);
			expect(missing.status()).toBe(404);
			expect(await missing.text()).toContain('There is no order nothing');
			expect((await request.get(`${path}/7/`)).status()).toBe(200);
		});
	}

	test('a client navigation follows the redirect of a server component', async ({ page }) => {
		const problems = await watch(page);
		await page.goto('/');
		await hydrate(page);
		await page.getByRole('link', { name: 'A moved order' }).click();
		await page.waitForURL('**/orders/7/');
		await expect(page.getByTestId('order')).toHaveText('Order 7');
		const stepper = page.getByTestId('stepper-order');
		await stepper.click();
		await expect(stepper).toHaveText('order: 1');
		expect(problems).toEqual([]);
	});
}

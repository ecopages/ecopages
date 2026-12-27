import { expect, test } from '../../../e2e/app-fixture.ts';
import { watch } from './helpers';

test('islands in a server part run on a page that does not hydrate, each once', async ({ page }) => {
	const problems = await watch(page);
	const scripts: string[] = [];
	page.on('request', (sent) => void (sent.resourceType() === 'script' && scripts.push(sent.url())));
	await page.goto('/islands/', { waitUntil: 'networkidle' });
	expect(await page.textContent('body')).toContain('DATABASE_MODULE_MARKER');
	await page.getByTestId('stepper-box').click();
	await expect(page.getByTestId('stepper-box')).toHaveText('box: 1');

	const late = page.getByTestId('stepper-late');
	const before = scripts.length;
	await expect(page.locator('[data-eco-late-island-module]')).toHaveCount(1);
	await late.evaluate((button: HTMLElement) => button.click());
	await expect(late).toHaveText('late: 1');
	expect(scripts.length).toBeGreaterThan(before);
	await expect(page.locator('[data-eco-late-island-module]')).toHaveCount(0);
	expect(problems).toEqual([]);
});

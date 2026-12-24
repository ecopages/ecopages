import { expect, test } from '../../../e2e/base-test.ts';
import { getPageTestId } from '../src/data/primary-links';
import { clickPrimaryLink, gotoPath, trackRuntimeErrors } from './test-support';

test('an Alpine counter works on the first visit and after a client navigation back @content', async ({ page }) => {
	const runtime = trackRuntimeErrors(page);
	await gotoPath(page, '/alpine');
	const counter = page.getByTestId('alpine-counter');
	const increment = async (expected: string) => {
		await expect(counter).toHaveAttribute('data-ready', 'true');
		await counter.getByRole('button', { name: 'Increment' }).click();
		await expect(counter.locator('span')).toHaveText(expected);
	};
	await increment('3');

	await clickPrimaryLink(page, '/images/');
	await expect(page.getByTestId(getPageTestId('/images'))).toBeVisible();
	await clickPrimaryLink(page, '/alpine/');

	await increment('3');
	runtime.assertClean();
});

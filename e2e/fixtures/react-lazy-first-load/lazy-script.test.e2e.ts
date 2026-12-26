import { expect, test } from '../../app-fixture';
import { waitForReactHydration } from '../../utils/react-hydration';
import { gotoAndWait } from '../../utils/test-helpers';

test('a lazy script on a Component of a hydrating React Page loads on its trigger, with no mismatch', async ({
	page,
}) => {
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	await gotoAndWait(page, '/lazy-script/');
	const opener = page.getByTestId('opener');
	await waitForReactHydration(opener);
	await expect(opener).toHaveAttribute('data-eco-bound', 'true');
	await expect(page.locator('html')).not.toHaveAttribute('data-opener');

	await opener.click();

	await expect(page.locator('html')).toHaveAttribute('data-opener', 'opened');
	await expect(opener).toHaveText('clicked 1');
	expect(errors).toEqual([]);
});

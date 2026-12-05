import { expect, test } from '@playwright/test';
import { gotoPath, trackRuntimeErrors } from './test-support';

test('renders and hydrates a React view of a linked package that app.ts renders @content', async ({ page }) => {
	const runtime = trackRuntimeErrors(page);

	await gotoPath(page, '/explicit/package-react-view');

	const root = page.getByTestId('page-package-react-view');
	await expect(root).toBeVisible();
	await page.waitForFunction(() => !!window.__ECO_PAGES__?.react?.pageRoot);
	await root.locator('[data-package-react-inc]').click();
	await expect(root.locator('[data-package-react-value]')).toHaveText('1');

	runtime.assertClean();
});

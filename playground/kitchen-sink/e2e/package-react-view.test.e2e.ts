import { expect, test } from '../../../e2e/base-test.ts';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration';
import { gotoPath, trackRuntimeErrors } from './test-support';

test('renders and hydrates a React view of a linked package that app.ts renders @content', async ({ page }) => {
	const runtime = trackRuntimeErrors(page);

	await gotoPath(page, '/explicit/package-react-view');

	const root = page.getByTestId('page-package-react-view');
	await expect(root).toBeVisible();
	const increment = root.locator('[data-package-react-inc]');
	await waitForReactHydration(increment);
	await increment.click();
	await expect(root.locator('[data-package-react-value]')).toHaveText('1');

	runtime.assertClean();
});

test('renders and hydrates a React view of a package installed in node_modules that app.ts renders @content', async ({
	page,
}) => {
	const runtime = trackRuntimeErrors(page);

	await gotoPath(page, '/explicit/installed-react-view');

	const root = page.getByTestId('page-installed-react-view');
	await expect(root).toBeVisible();
	const increment = root.locator('[data-installed-react-inc]');
	await waitForReactHydration(increment);
	await increment.click();
	await expect(root.locator('[data-installed-react-value]')).toHaveText('1');

	runtime.assertClean();
});

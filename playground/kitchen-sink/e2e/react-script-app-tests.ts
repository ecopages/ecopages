import { expect, test } from '../../../e2e/base-test.ts';
import { incrementCounter } from './counters';
import { getPageTestId } from '../src/data/primary-links';
import { clickPrimaryLink, gotoPath, trackRuntimeErrors } from './test-support';

/**
 * Registers the check for the Ecopages JSX Page whose `.script.tsx` mounts a React counter with `createRoot`,
 * with no React Page or island around it.
 */
export function registerReactScriptAppTests() {
	test('mounts a React app from a client script on an Ecopages JSX Page @content', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPath(page, '/react-script-app');

		const root = page.getByTestId('react-script-app');
		await expect(root.locator('[data-react-value]')).toHaveText('0');
		await expect(root.locator('[data-react-counter]')).toHaveCSS('display', 'inline-flex');

		await incrementCounter(root.locator('[data-react-inc]'), root.locator('[data-react-value]'), '1');

		runtime.assertClean();
	});

	test('mounts the React app again when a client navigation comes back to the Page @content', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);
		await gotoPath(page, '/react-script-app');
		const root = page.getByTestId('react-script-app');
		await expect(root.locator('[data-react-value]')).toHaveText('0');

		await clickPrimaryLink(page, '/images/');
		await expect(page.getByTestId(getPageTestId('/images'))).toBeVisible();
		await clickPrimaryLink(page, '/react-script-app/');

		await expect(root.locator('[data-react-value]')).toHaveText('0');
		await incrementCounter(root.locator('[data-react-inc]'), root.locator('[data-react-value]'), '1');
		runtime.assertClean();
	});
}

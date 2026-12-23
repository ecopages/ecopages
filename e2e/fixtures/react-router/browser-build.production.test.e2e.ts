import { fetchRoute } from '../../base-test.ts';
import { test, expect } from '../../app-fixture';
import { waitForReactHydration } from '../../utils/react-hydration';

const providerPath = '/identity/provider/';
const counterPath = '/identity/';
const browserBuildMeta = 'meta[name="eco-browser-build"]';

/** @remarks The starting document models a tab opened before the running build was deployed. */
test('a link into a page of another build loads the document', async ({ page }) => {
	await page.route(`**${providerPath}`, async (route) => {
		const response = await fetchRoute(route, { 'accept-encoding': 'identity' });
		const html = await response.text();
		await route.fulfill({
			response,
			body: html.replace(
				/<meta name="eco-browser-build" content="[^"]+">/,
				'<meta name="eco-browser-build" content="previous-build">',
			),
		});
	});
	await page.goto(providerPath);
	await expect(page.locator(browserBuildMeta)).toHaveAttribute('content', 'previous-build');
	const link = page.getByTestId('identity-link');
	await waitForReactHydration(link);
	await link.click();

	await expect(page.getByTestId('identity-counter')).toHaveText('0');
	await expect(page.locator(browserBuildMeta)).toHaveAttribute('content', /^[a-f0-9]+$/);
	expect(await page.evaluate(() => new URL(performance.getEntriesByType('navigation')[0]!.name).pathname)).toBe(
		counterPath,
	);
});

test('a link within one build swaps the page', async ({ page }) => {
	await page.goto(providerPath);
	const buildMeta = page.locator(browserBuildMeta);
	await expect(buildMeta).toHaveAttribute('content', /^[a-f0-9]+$/);
	const browserBuild = (await buildMeta.getAttribute('content'))!;
	const link = page.getByTestId('identity-link');
	await waitForReactHydration(link);
	await link.click();

	await expect(page.getByTestId('identity-counter')).toHaveText('0');
	await expect(page).toHaveURL(new RegExp(`${counterPath}$`));
	await expect(buildMeta).toHaveAttribute('content', browserBuild);
	expect(await page.evaluate(() => new URL(performance.getEntriesByType('navigation')[0]!.name).pathname)).toBe(
		providerPath,
	);
});

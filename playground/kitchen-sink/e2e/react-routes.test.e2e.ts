import { expect, pageRequest, test } from '../../../e2e/base-test.ts';
import type { Page } from 'playwright-core';
import { integrationMatrixTestIds } from '../src/data/integration-matrix';
import { getPageTestId } from '../src/data/primary-links';
import {
	assertAllCountersInteractivity,
	assertRadiantCounterInteractivity,
	gotoPath,
	incrementCounter,
	trackRuntimeErrors,
} from './helpers';
import { trackReactModules } from '../../../e2e/utils/react-modules';

async function waitForReactPageHydration(page: Page) {
	await page.locator('body[data-eco-hydrated]').waitFor({ state: 'attached', timeout: 10000 });
}

async function assertReactPageBootstrapHasNoBareCoreImports(page: Page) {
	const bootstrapSrc = await page.locator('script[data-eco-page-bootstrap]').first().getAttribute('src');
	expect(bootstrapSrc).toBeTruthy();

	const response = await pageRequest(page).get(bootstrapSrc!);
	expect(response.ok()).toBe(true);
	const body = await response.text();
	expect(body).not.toMatch(/from\s+["']@ecopages\/core\//);
	expect(body).not.toMatch(/from\s+["']@ecopages\/react\/layout-compose["']/);
}

test.describe('React routes interactivity @content', () => {
	test('cold-loads React MDX and increments the page counter', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);
		const readReactModules = trackReactModules(page);

		await gotoPath(page, '/react-content');
		await expect(page.getByTestId('page-react-content')).toBeVisible();
		await waitForReactPageHydration(page);
		await assertReactPageBootstrapHasNoBareCoreImports(page);

		const root = page.getByTestId('page-react-content');
		await expect(root.locator('[data-react-value]')).toHaveText('0');
		await incrementCounter(root.locator('[data-react-inc]'), root.locator('[data-react-value]'), '1');
		await expect(root.locator('lit-counter')).toHaveCount(1);
		await expect.poll(() => page.evaluate(() => customElements.get('lit-counter') !== undefined)).toBe(true);
		expect(await readReactModules()).toHaveLength(1);

		runtime.assertClean();
	});

	test('renders an EcoImage in the browser after a click', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);
		await gotoPath(page, '/react-notes');
		await waitForReactPageHydration(page);
		const image = page.getByAltText('Kita Kamakura from the browser');
		await expect(image).toHaveCount(0);

		await page.getByRole('button', { name: 'Show the image' }).click();

		await expect(image).toHaveAttribute('srcset', /\.webp \d+w/u);
		await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
		runtime.assertClean();
	});

	test('keeps React MDX counters interactive after browser-router and react-router handoffs', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPath(page, '/docs');
		await page.getByTestId('primary-link-react-content').click();
		await expect(page.getByTestId('page-react-content')).toBeVisible({ timeout: 15_000 });
		await waitForReactPageHydration(page);
		await incrementCounter(
			page.getByTestId('page-react-content').locator('[data-react-inc]'),
			page.getByTestId('page-react-content').locator('[data-react-value]'),
			'1',
		);

		await page.getByTestId('route-link-react-lab').click();
		await expect(page.getByRole('heading', { name: 'React Page Route' })).toBeVisible({ timeout: 15_000 });
		await waitForReactPageHydration(page);

		await page.getByTestId('primary-link-react-content').click();
		await expect(page.getByTestId('page-react-content')).toBeVisible({ timeout: 15_000 });
		await waitForReactPageHydration(page);
		await incrementCounter(
			page.getByTestId('page-react-content').locator('[data-react-inc]'),
			page.getByTestId('page-react-content').locator('[data-react-value]'),
			'1',
		);

		runtime.assertClean();
	});

	test('cold-loads Kita-hosted React islands without prior React page activation', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);
		const readReactModules = trackReactModules(page);

		await gotoPath(page, '/integration-matrix/react-entry');
		await expect(page.getByTestId(integrationMatrixTestIds.hostShellStack)).toBeVisible({ timeout: 15_000 });

		await assertAllCountersInteractivity(page.getByTestId('integration-matrix-shell-counters-react'));
		expect(await readReactModules()).toHaveLength(1);

		runtime.assertClean();
	});

	test('keeps a radiant light-DOM counter interactive after client navigation', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPath(page, '/integration-matrix/ecopages-jsx-entry');
		const counter = page.locator('radiant-counter[data-radiant-counter]').first();
		await assertRadiantCounterInteractivity(counter, '0');

		await page.getByTestId('primary-link-images').click();
		await expect(page.getByTestId(getPageTestId('/images'))).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL(/\/integration-matrix\/ecopages-jsx-entry\/?$/);

		await assertRadiantCounterInteractivity(counter, '0');
		runtime.assertClean();
	});
});

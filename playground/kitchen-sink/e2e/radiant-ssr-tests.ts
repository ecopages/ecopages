import { expect, test } from '../../../e2e/base-test.ts';
import { integrationMatrixHostPages } from '../src/data/integration-matrix';
import { getPrimaryLinkTestId } from '../src/data/primary-links';
import { assertRadiantCounterInteractivity } from './helpers';

/**
 * Registers the server-render checks for the Radiant counter, whose `ssr: true` script Ecopages JSX evaluates.
 *
 * @remarks
 * Each host page renders the counter through its Ecopages JSX Component, from a Lit, Kita, React or Ecopages JSX
 * host. Radiant stamps `data-radiant-ssr` on an element it server-rendered, so every occurrence must carry it.
 */
export function registerRadiantSsrTests() {
	test.describe('Radiant SSR of ssr scripts @parity', () => {
		for (const hostPage of integrationMatrixHostPages) {
			test(`${hostPage.host} entry server-renders every radiant-counter`, async ({ request }) => {
				const response = await request.get(hostPage.href);
				expect(response.ok()).toBe(true);
				const markup = await response.text();

				const elements = markup.match(/<radiant-counter\b[^>]*>/g) ?? [];
				const serverRendered = elements.filter((element) => /\sdata-radiant-ssr\b/.test(element));

				expect(elements.length).toBeGreaterThan(0);
				expect(serverRendered).toHaveLength(elements.length);
			});
		}
	});
}

/** Registers browser checks for the Ecopages JSX hydrator and client-only Radiant elements. */
export function registerRadiantHydratorTests() {
	test.describe('Radiant hydrator bootstrap @parity', () => {
		test('loads the head module on navigation to a page with a server-rendered host', async ({ page }) => {
			const pageErrors: string[] = [];
			page.on('pageerror', (error) => pageErrors.push(error.message));
			await page.goto('/script-hmr');
			await expect(page.getByTestId('script-hmr-widget')).toHaveText('SCRIPT_WIDGET_BASELINE');

			const hydratorScript = page.locator('head script[data-eco-script-id="ecopages-jsx-radiant-hydrator"]');
			await expect(hydratorScript).toHaveCount(0);
			const initialDocument = await page.evaluateHandle(() => document);

			await page.getByTestId(getPrimaryLinkTestId('/integration-matrix/ecopages-jsx-entry')).click();
			await expect(hydratorScript).toHaveAttribute('type', 'module');
			expect(await initialDocument.evaluate((initial) => initial === document)).toBe(true);
			await expect
				.poll(() =>
					page.evaluate(
						() =>
							(globalThis as Record<symbol, unknown>)[
								Symbol.for('@ecopages/radiant.hydrator-installed')
							] === true,
					),
				)
				.toBe(true);
			await assertRadiantCounterInteractivity(page.locator('#ecopages-jsx-entry-radiant'), '0');
			expect(pageErrors).toEqual([]);
		});
	});
}

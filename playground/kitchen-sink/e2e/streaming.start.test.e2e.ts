import { expect, test } from '../../../e2e/app-fixture.ts';
import { defineStreamingTests, streamingDemos } from './streaming-tests';

test.describe('Streaming demo pages of a built app under `ecopages start`', () => {
	defineStreamingTests(test, { streams: true });

	test('shows the fallbacks when a visitor follows the slow version of a demo', async ({ page }) => {
		for (const { name, parts } of streamingDemos) {
			await page.goto('/streaming/');
			await page.getByRole('link', { name: `Slow version of the ${name} demo` }).click({ noWaitAfter: true });

			for (const part of parts) await expect(page.getByTestId(`stream-${part}-fallback`)).toBeVisible();
		}
	});
});

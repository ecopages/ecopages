import { expect, test } from '../../base-test.ts';
import { gotoAndWait } from '../../utils/test-helpers';

/**
 * E2E tests for the heading anchors `rehypeHeadingAnchors` adds and `registerHeadingAnchors()` makes copy.
 */
test.describe('Docs heading anchors', () => {
	const PAGE = '/docs/core/request-locals/';
	const HEADING = 'h2#where-the-types-come-from';

	test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

	test.beforeEach(async ({ page }) => {
		await gotoAndWait(page, PAGE);
	});

	test('shows the anchor on hover, and a click copies the URL and sets the hash', async ({ page, baseURL }) => {
		const heading = page.locator(HEADING);
		const anchor = heading.locator('a.docs-heading-anchor');
		await heading.scrollIntoViewIfNeeded();
		await expect(anchor).toHaveCSS('opacity', '0');

		await heading.hover();
		await expect(anchor).toHaveCSS('opacity', '1');
		await expect(anchor).toHaveAccessibleName('Link to section: Where the types come from');

		await anchor.click();

		const expected = `${baseURL}${PAGE}#where-the-types-come-from`;
		await expect(page).toHaveURL(expected);
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
		await expect(page.locator('[data-copy-status]')).toHaveText('Link copied to clipboard');
		await expect(heading).toBeInViewport();
	});

	test('the table of contents lists the headings without anchor text', async ({ page }) => {
		const labels = await page.locator('rui-toc a.rui-toc__link').allTextContents();

		expect(labels).toContain('Where the types come from');
		expect(labels.join('\n')).not.toContain('Link to section');
	});
});

import { expect, test, type Page } from '@playwright/test';
import { getPrimaryLinkTestId, primaryLinks } from '../src/data/primary-links';

const nav = (page: Page) => page.locator('nav[aria-label="Primary"]');

/** Collects uncaught errors and what a client runtime logs, which is where React reports a hydration mismatch. */
function collectReports(page: Page): string[] {
	const reports: string[] = [];
	page.on('pageerror', (error) => reports.push(error.message));
	page.on('console', (message) => {
		if (['error', 'warning'].includes(message.type())) reports.push(message.text());
	});
	return reports;
}

async function expectCurrent(page: Page, href: string): Promise<void> {
	await expect(page).toHaveURL((url) => url.pathname === href);
	await expect(page.getByTestId(getPrimaryLinkTestId(href))).toHaveAttribute('aria-current', 'page');
	await expect(nav(page).locator('[aria-current]')).toHaveCount(1);
}

async function follow(page: Page, href: string): Promise<void> {
	await page.getByTestId(getPrimaryLinkTestId(href)).click();
	await expectCurrent(page, href);
}

/** Loads `href` and waits until the router that owns it has taken over, so the next click is a client navigation. */
async function load(page: Page, href: string): Promise<void> {
	await page.goto(href);
	await page.waitForLoadState('load');
	await expectCurrent(page, href);
}

/** Marks the document, and returns the check that no navigation since has replaced it. */
async function watchForDocumentLoad(page: Page): Promise<() => Promise<void>> {
	await page.evaluate(() => Object.assign(window, { sameDocument: true }));
	return async () => expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
}

test.describe('The current page in the menu @content', () => {
	for (const href of ['/streaming/kita/', '/react-lab/', '/patterns/middleware/']) {
		test(`is marked after a full load of ${href}`, async ({ page }) => {
			const reports = collectReports(page);

			await load(page, href);

			expect(reports).toEqual([]);
		});
	}

	test('is marked after a navigation of either router, a switch between them, back and forward', async ({ page }) => {
		const reports = collectReports(page);
		await load(page, '/images/');
		const expectSameDocument = await watchForDocumentLoad(page);

		await follow(page, '/transitions/');
		await follow(page, '/react-lab/');
		await expect(page.locator('body[data-eco-hydrated]')).toBeAttached();
		await follow(page, '/react-server-files/');
		await follow(page, '/docs/');
		await follow(page, '/react-content/');

		await page.goBack();
		await expectCurrent(page, '/docs/');
		await page.goBack();
		await expectCurrent(page, '/react-server-files/');
		await page.goForward();
		await expectCurrent(page, '/docs/');

		await expectSameDocument();
		expect(reports).toEqual([]);
	});

	test('keeps the scroll position of the menu across navigations', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 500 });
		await load(page, '/images/');
		const expectSameDocument = await watchForDocumentLoad(page);
		const scrollTop = () => nav(page).evaluate((element) => element.scrollTop);
		await nav(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
		const scrolled = await scrollTop();
		expect(scrolled).toBeGreaterThan(0);

		/** Kita to Kita, Kita to React, React to React and React to Kita. */
		for (const href of ['/transitions/', '/react-content/', '/react-lab/', '/postcss/']) {
			await page.getByTestId(getPrimaryLinkTestId(href)).dispatchEvent('click');
			await expectCurrent(page, href);
			expect(await scrollTop(), `after ${href}`).toBe(scrolled);
		}

		await expectSameDocument();
	});

	test('can be skipped to reach the content', async ({ page }) => {
		await load(page, '/images/');

		await page.keyboard.press('Tab');
		const skip = page.getByRole('link', { name: 'Skip to content' });
		await expect(skip).toBeFocused();
		await expect(skip).toBeInViewport();
		await page.keyboard.press('Enter');

		await expect(page.locator('main')).toBeFocused();
	});

	test('sits beside one level-one heading on every page it links to', async ({ page }) => {
		const counts: Record<string, number> = {};
		for (const { href } of primaryLinks) {
			await page.goto(href);
			counts[href] = await page.getByRole('heading', { level: 1 }).count();
		}

		expect(counts).toEqual(Object.fromEntries(primaryLinks.map(({ href }) => [href, 1])));
	});
});

test.describe('The menu on a narrow screen @content', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('is folded, opens, and folds again after a client navigation', async ({ page }) => {
		const reports = collectReports(page);
		await load(page, '/images/');
		const expectSameDocument = await watchForDocumentLoad(page);
		const toggle = nav(page).locator('summary');

		for (const href of ['/transitions/', '/react-lab/', '/react-content/', '/docs/']) {
			await expect(page.getByTestId(getPrimaryLinkTestId(href))).toBeHidden();
			await toggle.click();
			await follow(page, href);
			await expect(nav(page).locator('details')).not.toHaveAttribute('open');
		}

		await expectSameDocument();
		expect(reports).toEqual([]);
	});

	test('does not make any page scroll sideways at 360 px', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 800 });
		const overflowing: string[] = [];
		for (const { href } of primaryLinks) {
			await page.goto(href);
			const width = await page.evaluate(() => document.documentElement.scrollWidth);
			if (width > 360) overflowing.push(`${href} ${width}`);
		}

		expect(overflowing).toEqual([]);
	});
});

test.describe('The menu without JavaScript @content', () => {
	test.use({ javaScriptEnabled: false });

	test('opens on a narrow screen and follows a link', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/images/');

		await nav(page).locator('summary').click();
		await page.getByTestId(getPrimaryLinkTestId('/transitions/')).click();

		await expect(page).toHaveURL(/\/transitions\/$/);
	});

	test('shows every link on a wide screen', async ({ page }) => {
		await page.goto('/images/');

		for (const { href } of primaryLinks) {
			await expect(page.getByTestId(getPrimaryLinkTestId(href))).toBeVisible();
		}
	});
});

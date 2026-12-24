import type { Browser, Page } from '@playwright/test';
import axe from 'axe-core';
import { expect, test } from '../../app-fixture.ts';

const MIN_CONTRAST = 4.5;

/** Pages of one folder that are checked. The pages of a large catalog share a Route, so a few stand for them all. */
const MAX_PAGES_IN_FOLDER = 12;

/** Adds the pages of `origin` that `page` links to, by path. */
async function addLinkedPages(page: Page, origin: string, found: Set<string>): Promise<void> {
	const hrefs = await page
		.locator('a[href]')
		.evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
	for (const href of hrefs) {
		const url = URL.canParse(href) ? new URL(href) : undefined;
		if (url?.origin !== origin || /\.\w+$/u.test(url.pathname)) continue;
		const folder = url.pathname.replace(/[^/]+\/?$/u, '');
		const siblings = [...found].filter((path) => path.replace(/[^/]+\/?$/u, '') === folder);
		if (siblings.length < MAX_PAGES_IN_FOLDER) found.add(url.pathname);
	}
}

/**
 * What a visitor on a phone cannot reach or read on `page`, one line for each fault.
 *
 * @remarks
 * axe allows large text a contrast of 3, so the ratio it measured is compared here. Text of the very color of its
 * background is among the results axe leaves undecided. Animations are ended first, as a fade has every contrast.
 */
async function findFaults(page: Page): Promise<string[]> {
	const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
	await page.evaluate(axe.source);
	const { violations, passes, incomplete } = await page.evaluate(() => {
		for (const animation of document.getAnimations()) {
			if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
		}
		return (window as unknown as { axe: typeof axe }).axe.run(document, { runOnly: ['color-contrast'] });
	});
	const unreadable = [...violations, ...passes, ...incomplete]
		.flatMap(({ nodes }) => nodes)
		.map(({ target, any: [check] }) => ({ target, ...check?.data }))
		.filter(({ contrastRatio }) => contrastRatio > 0 && contrastRatio < MIN_CONTRAST)
		.map(({ target, contrastRatio, fgColor, bgColor }) => {
			return `${target.join(' ')} has contrast ${contrastRatio}, ${fgColor} on ${bgColor}`;
		});
	return content > screen ? [`scrolls sideways, ${content} px wide`, ...unreadable] : unreadable;
}

/** The faults of every page linked from the home page and the 404 page. A link to an API answers no page, so it is skipped. */
async function findFaultsOfApp(browser: Browser, origin: string, colorScheme: 'light' | 'dark'): Promise<string[]> {
	const context = await browser.newContext({ colorScheme, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	const pages = new Set(['/', '/no-such-page/']);
	const faults: string[] = [];
	for (const path of pages) {
		const response = await page.goto(new URL(path, origin).href);
		if (!response?.headers()['content-type']?.startsWith('text/html')) continue;
		await addLinkedPages(page, origin, pages);
		for (const fault of await findFaults(page)) faults.push(`${path} ${fault}`);
	}
	await context.close();
	return faults;
}

for (const colorScheme of ['light', 'dark'] as const) {
	test(`every page fits a phone and its text is readable, ${colorScheme}`, async ({ browser, app }) => {
		expect(await findFaultsOfApp(browser, app.url, colorScheme)).toEqual([]);
	});
}

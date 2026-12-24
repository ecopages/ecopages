import type { Browser, Page } from '@playwright/test';
import axe from 'axe-core';
import { expect, test } from '../../app-fixture.ts';

/**
 * Screens as wide as a phone and a desktop, and taller than any page.
 *
 * @remarks
 * A docs page scrolls inside a layout as tall as the screen, and axe cannot measure the text such a layout cuts off.
 */
const PHONE = { width: 390, height: 10_000 };
const DESKTOP = { ...PHONE, width: 1280 };

/**
 * Pages of one folder that are checked. The pages of a large catalog share a Route, so a few stand for them all. The
 * URLs with a query count as one folder.
 */
const MAX_PAGES_IN_FOLDER = 12;

const MISSING_PAGE = '/no-such-page/';

/** The links of a template that answer no page: eco-commerce shows its JSON API in the footer. */
const NOT_PAGES = ['/api/products'];

/** Templates with one color scheme. */
const LIGHT_ONLY = ['template-eco-commerce-control-start-e2e'];

/** axe's own options for this check, but for `ignorePseudo` and the contrast of large text, of which axe asks 3. */
const CONTRAST_OPTIONS = {
	ignoreUnicode: true,
	ignoreLength: false,
	ignorePseudo: true,
	boldValue: 700,
	boldTextPt: 14,
	largeTextPt: 18,
	contrastRatio: { normal: { expected: 4.5 }, large: { expected: 4.5 } },
	pseudoSizeThreshold: 0.25,
	shadowOutlineEmMax: 0.2,
	textStrokeEmMin: 0.03,
};

function folderOf(path: string): string {
	return path.includes('?') ? '?' : path.replace(/[^/]+\/?$/u, '');
}

/** Adds the pages of `origin` that `page` links to. A link to a file, such as a feed, is left out. */
async function addLinkedPages(page: Page, origin: string, found: Set<string>): Promise<void> {
	const hrefs = await page
		.locator('a[href]')
		.evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
	for (const href of hrefs) {
		const url = URL.canParse(href) ? new URL(href) : undefined;
		if (url?.origin !== origin || /\.\w+$/u.test(url.pathname)) continue;
		const path = `${url.pathname}${url.search}`;
		const siblings = [...found].filter((other) => folderOf(other) === folderOf(path));
		if (siblings.length < MAX_PAGES_IN_FOLDER) found.add(path);
	}
}

/**
 * What a visitor on a phone cannot reach or read on `page`, one line for each fault.
 *
 * @remarks
 * axe measures text on a plain background. It leaves these undecided, and so does this check: text over an image or a
 * gradient, and text that another element covers or that is cut off, such as the columns of a table that scrolls. It does
 * not know the shapes behind the text of an SVG, such as a diagram, and the background of a pseudo-element is not
 * counted. Text of the very color of its background is undecided for axe too, but has a ratio, so it is a fault here.
 * Animations are ended first, as a fade has every contrast.
 *
 * The parts around the heading of the page must not scroll sideways either: the article of a docs page scrolls inside
 * its layout, so a wide part moves the whole article while the document stays as wide as the screen.
 */
async function findFaultsOnPhone(page: Page): Promise<string[]> {
	const wide = await page.evaluate(() => {
		const parts = new Set<Element>([document.documentElement]);
		for (const heading of document.querySelectorAll('h1')) {
			for (let part = heading.parentElement; part; part = part.parentElement) {
				if (/auto|scroll/u.test(getComputedStyle(part).overflowX)) parts.add(part);
			}
		}
		return [...parts]
			.filter((part) => part.scrollWidth > part.clientWidth)
			.map((part) => {
				const name = [part.localName, ...part.classList].join('.');
				return `scrolls sideways, ${name} is ${part.scrollWidth} px in ${part.clientWidth}`;
			});
	});
	await page.evaluate(axe.source);
	const { violations, incomplete } = await page.evaluate((options) => {
		for (const animation of document.getAnimations()) {
			if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
		}
		const { axe: runner } = window as unknown as { axe: typeof axe };
		runner.configure({ checks: [{ id: 'color-contrast', options }] });
		return runner.run(document, { runOnly: ['color-contrast', 'scrollable-region-focusable'] });
	}, CONTRAST_OPTIONS);
	const nodesOf = (results: typeof violations, id: string) =>
		results.filter((result) => result.id === id).flatMap(({ nodes }) => nodes);
	const unreadable = [...nodesOf(violations, 'color-contrast'), ...nodesOf(incomplete, 'color-contrast')]
		.map(({ target, any: [check] }) => ({ target, ...check?.data }))
		.filter(({ contrastRatio }) => contrastRatio > 0)
		.map(({ target, contrastRatio, fgColor, bgColor }) => {
			return `${target.join(' ')} has contrast ${contrastRatio}, ${fgColor} on ${bgColor}`;
		});
	const unreachable = nodesOf(violations, 'scrollable-region-focusable').map(({ target }) => {
		return `${target.join(' ')} scrolls, but the keyboard does not reach it`;
	});
	return [...wide, ...unreadable, ...unreachable];
}

/**
 * The tables of `page` whose rows do not fill the element around them on a wide screen.
 *
 * @remarks
 * A table with `display: block`, which lets it scroll on a phone, is as wide as its parent while its rows are not.
 */
async function findNarrowTables(page: Page): Promise<string[]> {
	if ((await page.locator('table').count()) === 0) return [];
	await page.setViewportSize(DESKTOP);
	const faults = await page.locator('table').evaluateAll((tables) =>
		(tables as HTMLTableElement[]).flatMap((table) => {
			const parent = table.parentElement!;
			const { paddingLeft, paddingRight } = getComputedStyle(parent);
			const room = Math.floor(parent.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
			const row = Math.ceil(table.rows[0]?.getBoundingClientRect().width ?? 0);
			return row < room - 2 ? [`a table fills ${row} of ${room} px at ${innerWidth} px`] : [];
		}),
	);
	await page.setViewportSize(PHONE);
	return faults;
}

/**
 * The faults of the pages a visitor reaches by links from the home page and the 404 page, without signing in.
 */
async function findFaultsOfApp(browser: Browser, origin: string, colorScheme: 'light' | 'dark'): Promise<string[]> {
	const context = await browser.newContext({ colorScheme, viewport: PHONE });
	const page = await context.newPage();
	const paths = new Set(['/', MISSING_PAGE]);
	const faults: string[] = [];
	let linkedPages = 0;
	for (const path of paths) {
		const response = await page.goto(new URL(path, origin).href);
		const status = response?.status();
		if (status !== (path === MISSING_PAGE ? 404 : 200)) faults.push(`${path} answers ${status}`);
		const type = response?.headers()['content-type'];
		if (!type?.startsWith('text/html')) {
			if (!NOT_PAGES.includes(path)) faults.push(`${path} answers ${type}, which is no page`);
			continue;
		}
		if (path !== '/' && path !== MISSING_PAGE) linkedPages++;
		await addLinkedPages(page, origin, paths);
		for (const fault of [...(await findFaultsOnPhone(page)), ...(await findNarrowTables(page))]) {
			faults.push(`${path} ${fault}`);
		}
	}
	if (linkedPages === 0) faults.push('no page is linked from the home page');
	await context.close();
	return faults;
}

for (const colorScheme of ['light', 'dark'] as const) {
	test(`every page fits a phone and its text is readable, ${colorScheme}`, async ({ browser, app }) => {
		expect(await findFaultsOfApp(browser, app.url, colorScheme)).toEqual([]);
	});
}

test('a visitor who prefers a dark screen gets one', async ({ page, app }, { project }) => {
	const colorOfText = async (colorScheme: 'light' | 'dark') => {
		await page.emulateMedia({ colorScheme });
		await page.goto(app.url);
		return page.evaluate(() => getComputedStyle(document.body).color);
	};
	const changes = (await colorOfText('light')) !== (await colorOfText('dark'));
	expect(changes).toBe(!LIGHT_ONLY.includes(project.name));
});

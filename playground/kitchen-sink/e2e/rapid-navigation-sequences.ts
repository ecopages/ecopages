import { expect, type Page } from '@playwright/test';
import { watchForDocumentReload } from '../../../e2e/utils/document-reload';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration';
import { waitForNavigationOwner } from '../../../e2e/utils/test-helpers';
import { getPrimaryLinkTestId, kitchenSinkShellTestId, primaryLinks } from '../src/data/primary-links';

/** `random`, or comma-separated paths to repeat a sequence a failed run logged. */
const HOPS_ENV = 'ECOPAGES_E2E_HOPS';

/** The path the menu links `hop` at, which spells a Page path with its trailing slash. */
function menuHref(hop: string): string {
	const testId = getPrimaryLinkTestId(hop);
	const link = primaryLinks.find(({ href }) => getPrimaryLinkTestId(href) === testId);
	if (!link) throw new Error(`The kitchen sink menu has no link to ${hop}.`);
	return link.href;
}

/** The level-one heading of the HTML the server sends for `href`, which names the Page. */
async function readServerHeading(page: Page, href: string): Promise<string> {
	const heading = await page.evaluate(async (url) => {
		const html = await (await fetch(url)).text();
		return new DOMParser().parseFromString(html, 'text/html').querySelector('h1')?.textContent?.trim();
	}, href);
	if (!heading) throw new Error(`The server HTML of ${href} has no level-one heading.`);
	return heading;
}

/** Expects the page of `href` as the router left it: its address, heading, marked menu link and the shell. */
async function expectPage(page: Page, href: string, heading: string) {
	await expect(page).toHaveURL((url) => url.pathname === href, { timeout: 15_000 });
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading, { timeout: 15_000 });
	await expect(page.getByTestId(getPrimaryLinkTestId(href))).toHaveAttribute('aria-current', 'page');
	await expect(page.getByTestId(kitchenSinkShellTestId)).toBeVisible();
}

/**
 * Follows the menu link of every hop once the page before it is active, all in one document.
 *
 * @remarks
 * A page is active once its router owns the navigation, and a React Page also once React owns its heading, so the hop
 * after it leaves a mounted Page through the router that has to hand over.
 */
export async function followLinks(page: Page, hops: readonly string[]) {
	await waitForNavigationOwner(page, 'browser-router');
	const expectNoReload = await watchForDocumentReload(page);
	for (const hop of hops) {
		const href = menuHref(hop);
		const heading = await readServerHeading(page, href);
		await page.getByTestId(getPrimaryLinkTestId(href)).evaluate((link: HTMLElement) => link.click());
		await expectPage(page, href, heading);
		const isReact = reactPageKinds.has(hop);
		if (isReact) await waitForReactHydration(page.getByRole('heading', { level: 1 }));
		await waitForNavigationOwner(page, isReact ? 'react-router' : 'browser-router');
	}
	await expectNoReload();
}

/**
 * Clicks the menu link of every hop in one task, so each navigation starts before the one before it has finished, and
 * waits until the page of the last hop is on screen, in the document the hops started in.
 *
 * @remarks
 * The router drops the hops in between, so none of their pages becomes active; {@link followLinks} covers leaving one.
 * Start on a page browser-router owns. The end state is read as the router left it, with no reload: the address, the
 * heading of that Page's server HTML, the marked menu link and the shell. A hop with no link in the menu fails.
 */
export async function fireRapidLinkClicks(page: Page, hops: readonly string[]) {
	const hrefs = hops.map(menuHref);
	const last = hrefs.at(-1);
	if (last === undefined) throw new Error('A rapid navigation needs at least one hop.');
	const heading = await readServerHeading(page, last);
	await waitForNavigationOwner(page, 'browser-router');
	const expectNoReload = await watchForDocumentReload(page);

	const missing = await page.evaluate(
		(testIds) => {
			const links = testIds.map((id) => document.querySelector<HTMLAnchorElement>(`[data-testid="${id}"]`));
			const absent = testIds.filter((_, index) => links[index] === null);
			if (absent.length === 0) for (const link of links) link?.click();
			return absent;
		},
		hrefs.map((href) => getPrimaryLinkTestId(href)),
	);
	expect(missing, 'every hop has a link in the menu').toEqual([]);

	await expectPage(page, last, heading);
	await expectNoReload();
}

/**
 * The hops {@link HOPS_ENV} asks for: `random` for `count` random ones, or the paths to repeat. `undefined` when it is
 * not set.
 *
 * @remarks
 * Random hops are logged, so a failed run can be repeated.
 */
export function readRequestedHops(count: number): string[] | undefined {
	const requested = process.env[HOPS_ENV];
	if (!requested) return undefined;
	const hops =
		requested === 'random'
			? Array.from({ length: count }, () => primaryLinks[Math.floor(Math.random() * primaryLinks.length)]!.href)
			: requested.split(',');
	console.log(`Rapid hops, repeat them with ${HOPS_ENV}=${hops.join(',')}`);
	return hops;
}

/** The menu pages in an order that leaves and enters React Pages often. */
export const broadTraversalSequence = [
	'/',
	'/react-lab',
	'/integration-matrix/lit-entry',
	'/docs',
	'/react-content',
	'/integration-matrix',
	'/react-server-files',
	'/patterns/middleware',
	'/integration-matrix/react-entry',
	'/catalog/semantic-html',
	'/postcss',
	'/react-server-metadata',
	'/images',
	'/explicit/team',
	'/transitions',
	'/latest',
	'/api-lab',
];

/** One menu page of each kind: every Integration, an Explicit Route and a page that streams late content. */
const pageKinds = [
	'/images',
	'/react-lab',
	'/integration-matrix/lit-entry',
	'/docs',
	'/latest',
	'/integration-matrix/ecopages-jsx-entry',
	'/react-content',
	'/streaming/react',
];

/** The page kinds React renders. */
const reactPageKinds = new Set(['/react-lab', '/react-content', '/streaming/react']);

/**
 * One sequence per page kind, which together follow each kind with every other one once, and end once on each.
 *
 * @remarks
 * What a hop can break depends on the kind of the page it leaves behind and of the page it lands on, not on
 * which of two Kita Pages it is. The rows are those of a row-complete Latin square, which rotating the order
 * 0, 1, n-1, 2, n-2, … gives for an even number of kinds.
 */
export const pageKindSequences: string[][] = pageKinds.map((_, shift) =>
	pageKinds.map((__, position) => {
		const step = position % 2 === 1 ? (position + 1) / 2 : pageKinds.length - position / 2;
		return pageKinds[(step + shift) % pageKinds.length]!;
	}),
);

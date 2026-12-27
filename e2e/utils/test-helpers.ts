import { expect, type Page } from '@playwright/test';
import { toPagePath } from '../../packages/core/src/utils/page-format.ts';

/**
 * E2E Test Constants and Helpers
 */

export const PORTS = {
	BROWSER_ROUTER: 4002,
	REACT_ROUTER: 4003,
} as const;

export const URLS = {
	BROWSER_ROUTER: `http://localhost:${PORTS.BROWSER_ROUTER}`,
	REACT_ROUTER: `http://localhost:${PORTS.REACT_ROUTER}`,
} as const;

/**
 * Common test selectors
 */
export const SELECTORS = {
	BASE_LAYOUT: '[data-testid="base-layout"]',
	INDEX_PAGE: '[data-testid="index-page"]',
	ABOUT_PAGE: '[data-testid="about-page"]',
	POST_PAGE: '[data-testid="post-page"]',
	POST_TITLE: '[data-testid="post-title"]',
	LINK_HOME: '[data-testid="link-home"]',
	LINK_ABOUT: '[data-testid="link-about"]',
	LINK_POST: '[data-testid="link-post"]',
	LINK_MDX: '[data-testid="link-mdx"]',
	LINK_DOCS: '[data-testid="link-docs"]',
	MDX_CONTENT: '[data-testid="mdx-content"]',
	DOCS_PAGE: '[data-testid="docs-page"]',
} as const;

/**
 * Background colors used in fixture pages (for CSS verification)
 */
export const PAGE_COLORS = {
	INDEX: 'rgb(232, 245, 233)', // #e8f5e9
	ABOUT: 'rgb(227, 242, 253)', // #e3f2fd
	POST: 'rgb(255, 243, 224)', // #fff3e0
} as const;

/** A last path segment that names a file, such as `llms.txt`, whose URL is never spelled as a Page. */
const FILE_SEGMENT = /\.[A-Za-z0-9]+$/u;

/**
 * The pathname a request for `pathname` lands on: a Page path spelled with `toPagePath()`, `/about/` for `/about`, or
 * a file's path as written.
 *
 * @remarks
 * Dev, preview and start redirect every other spelling of a Page path to this one, so a test that loads `/about`
 * must end on `/about/`, and one that ends anywhere else has found a redirect that is missing.
 */
export function canonicalPathname(pathname: string): string {
	return FILE_SEGMENT.test(pathname.slice(pathname.lastIndexOf('/') + 1)) ? pathname : toPagePath(pathname);
}

/** Who answers the path a test loads: a Page, which servers redirect to its canonical spelling, or a handler. */
export type LoadedRoute = 'page' | 'handler';

/**
 * Waits until the page has loaded a document at `href`, when one is given: at its canonical spelling
 * ({@link canonicalPathname}) for a Page, and as written for a route a handler answers, which is never redirected.
 */
export async function waitForPageReady(page: Page, href?: string, route: LoadedRoute = 'page') {
	const targetUrl = href ? new URL(href, page.url()) : undefined;

	if (targetUrl) {
		const pathname = route === 'page' ? canonicalPathname(targetUrl.pathname) : targetUrl.pathname;
		await expect(page).toHaveURL((url) => url.pathname === pathname && url.search === targetUrl.search, {
			timeout: 10000,
		});
	}

	await page.waitForLoadState('domcontentloaded', { timeout: 10000 });
	await page.waitForFunction(
		() => document.readyState !== 'loading' && !!document.body && document.body.childElementCount > 0,
		null,
		{
			timeout: 10000,
		},
	);
}

export async function gotoAndWait(page: Page, href: string, route: LoadedRoute = 'page') {
	await page.goto(href, { waitUntil: 'commit' });
	await waitForPageReady(page, href, route);
}

export type DevCoreClient = typeof import('../../packages/core/src/client.ts');

/** @remarks Importing the URL the document loaded keeps test code on the same Browser Runtime instance. */
function readDevCoreClientUrl(): string {
	return (
		performance
			.getEntriesByType('resource')
			.find(({ name }) =>
				/^\/assets\/vendors\/ecopages-core-client\.[a-f0-9]+\.js$/u.test(new URL(name).pathname),
			)?.name ?? ''
	);
}

/** @throws When the document has not loaded the dev core client, so a test never skips its runtime check. */
export async function findDevCoreClientUrl(page: Page): Promise<string> {
	const url = await page.evaluate(readDevCoreClientUrl);
	if (!url) throw new Error(`The page at ${page.url()} has not loaded the dev core client from /assets/vendors/.`);
	return url;
}

/**
 * Waits until `owner` is the navigation coordinator's active owner and can handle SPA navigation.
 *
 * @remarks
 * The document attribute only names the owner the server rendered, and only a React Router Page carries it. The
 * coordinator's own state shows that the runtime registered, and React attaches its navigation listeners in the Page tree's commit effects, so
 * `react-router` also waits for `body[data-eco-hydrated]`.
 *
 * The client is imported before the check, which has to be synchronous: `waitForFunction` takes the promise of an async
 * one for a pass.
 */
export async function waitForNavigationOwner(page: Page, owner: string) {
	const client = await page.evaluateHandle(
		(url): Promise<DevCoreClient> => import(url),
		await findDevCoreClientUrl(page),
	);
	await page.waitForFunction(
		({ expectedOwner, client: { getEcoNavigationRuntime } }) => {
			const state = getEcoNavigationRuntime().getOwnerState();
			return (
				(document.documentElement.getAttribute('data-eco-document-owner') ?? 'browser-router') ===
					expectedOwner &&
				state.owner === expectedOwner &&
				state.canHandleSpaNavigation &&
				(expectedOwner !== 'react-router' || document.body.hasAttribute('data-eco-hydrated'))
			);
		},
		{ expectedOwner: owner, client },
	);
}

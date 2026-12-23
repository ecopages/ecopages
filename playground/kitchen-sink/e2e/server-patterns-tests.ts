import { expect, type APIRequestContext, type Page, type TestType } from '@playwright/test';
import { collectReports } from '../../../e2e/utils/client-reports.ts';
import { watchCspViolations } from '../../../e2e/utils/csp-violations.ts';
import { watchForDocumentReload } from '../../../e2e/utils/document-reload.ts';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration.ts';
import { getGuardCaseHref, guardRedirectHref, guardsPath } from '../src/data/guard-cases';
import { getPageTestId, getPrimaryLinkTestId, getRouteLinkTestId } from '../src/data/primary-links';
import { SESSION_TOKEN_PREFIX } from '../src/data/session-token';

export type ServerPatternsTestOptions = {
	/** Whether the 500 Page names the error. `ecopages dev` shows it; `ecopages start` keeps it on the server. */
	showsServerErrors: boolean;
	/** Whether the server sends the fallbacks before the content, as `ecopages start` does. */
	streams: boolean;
};

const localsPath = '/patterns/locals/';

const blockedCases = [
	{ name: 'invalid', status: 400, message: 'The guard could not read this request.' },
	{ name: 'signed-out', status: 401, message: 'Sign in to open this Page.' },
	{ name: 'forbidden', status: 403, message: 'Your role cannot open this Page.' },
	{ name: 'conflict', status: 409, message: 'Someone else changed this Page.' },
] as const;

const noncePages = [
	{ name: 'Ecopages JSX', path: '/streaming/nonce/', counter: 'radiant' },
	{ name: 'Kita', path: '/streaming/nonce-kita/', counter: 'kita' },
] as const;

const brokenMessage = 'The session store is down';

/** The routers a guarded link is followed under: the Page that holds the links, and the router that owns it. */
const linkPages = [
	{ router: 'browser router', path: guardsPath },
	{ router: 'React router', path: localsPath },
] as const;

/** The reports without the lines the browser itself logs for each response with `status`. */
const withoutFailedResources = (reports: readonly string[], status: number) =>
	reports.filter(
		(report) => !report.startsWith(`Failed to load resource: the server responded with a status of ${status} `),
	);

/** Loads a Page of the shared shell and waits until its router handles links. */
async function load(page: Page, path: string): Promise<void> {
	await page.goto(path);
	await page.waitForLoadState('load');
	await expect(page.getByTestId(getPrimaryLinkTestId(path))).toHaveAttribute('aria-current', 'page');
	if (path === localsPath) await waitForReactHydration(page.locator('[data-react-inc]'));
}

/** Expects what the Layout and the Page show from the Locals, and that the React tree works. */
async function expectLocalsPageToWork(page: Page): Promise<void> {
	await expect(page.getByTestId(getPageTestId(localsPath))).toBeVisible();
	await expect(page.locator('.shell-request')).toHaveText(/^[\da-f]{8} GET \/patterns\/locals\/$/);
	await expect(page.locator('.shell-meta')).toContainText('role: viewer');
	await expect(page.getByTestId('locals-role')).toHaveText('viewer');
	await expect(page.getByTestId('locals-permissions')).toHaveText('read, comment');

	const increment = page.locator('[data-react-inc]');
	await waitForReactHydration(increment);
	await increment.click();
	await expect(page.locator('[data-react-value]')).toHaveText('1');
}

/** The CSP nonce of the response header, and the one on each inline script the browser would run. */
async function readNonces(request: APIRequestContext, path: string) {
	const response = await request.get(path);
	const header = response.headers()['content-security-policy']!.match(/'nonce-([^']+)'/)![1]!;
	const inline = [...(await response.text()).matchAll(/<script(?![^>]*\ssrc=)([^>]*)>/g)]
		.map(([, attributes]) => attributes!)
		.filter((attributes) => !attributes.includes('type="application/json"'));
	return { header, scripts: inline.map((attributes) => attributes.match(/\snonce="([^"]*)"/)?.[1]) };
}

/** The middleware assertions that hold in development and in a built app. */
export function defineServerPatternsTests(
	test: TestType<{ page: Page; request: APIRequestContext }, object>,
	{ showsServerErrors, streams }: ServerPatternsTestOptions,
) {
	test.describe('Locals in a React Page and its Layout', () => {
		test('gives the Layout and the Page what both middleware stages provided', async ({ page }) => {
			const reports = collectReports(page);
			await page.goto(localsPath);

			await expectLocalsPageToWork(page);

			expect(reports).toEqual([]);
		});

		test('keeps the private Local out of the HTML and the page data', async ({ page }) => {
			const response = await page.goto(localsPath);
			const requestId = (await page.locator('.shell-request').textContent())!.split(' ')[0]!;
			const pageData = (await page.locator('#__ECO_PAGE_DATA__').textContent())!;

			expect(await response!.text()).not.toContain(SESSION_TOKEN_PREFIX);
			expect(pageData).toContain(requestId);
			expect(pageData).not.toContain('sessionToken');
			expect(pageData).not.toContain(SESSION_TOKEN_PREFIX);
			await expect(page.getByTestId('locals-token')).toHaveText(
				`${SESSION_TOKEN_PREFIX.length + requestId.length} characters, kept on the server`,
			);
		});

		for (const { from, path } of [
			{ from: 'a Kita Page', path: '/images/' },
			{ from: 'a React Page', path: '/react-lab/' },
		]) {
			test(`gives the Layout its props after a client navigation from ${from}`, async ({ page }) => {
				const reports = collectReports(page);
				await page.goto(path);
				await page.waitForLoadState('load');
				await expect(page.getByTestId(getPrimaryLinkTestId(path))).toHaveAttribute('aria-current', 'page');
				if (path === '/react-lab/') await expect(page.locator('body[data-eco-hydrated]')).toBeAttached();
				const expectSameDocument = await watchForDocumentReload(page);
				const fetched = page.waitForResponse((response) => new URL(response.url()).pathname === localsPath);

				await page.getByTestId(getPrimaryLinkTestId(localsPath)).click();

				await expectLocalsPageToWork(page);
				expect(await (await fetched).text()).not.toContain(SESSION_TOKEN_PREFIX);
				await expectSameDocument();
				expect(reports).toEqual([]);
			});
		}
	});

	test.describe('Guards', () => {
		test('let a request without a case through', async ({ request }) => {
			const response = await request.get(guardsPath);

			expect(response.status()).toBe(200);
			expect(await response.text()).toContain('The guard let this request through.');
		});

		for (const { name, status, message } of blockedCases) {
			test(`answer the ${name} case with ${status} and its error Page`, async ({ request }) => {
				const response = await request.get(getGuardCaseHref(name));
				const html = await response.text();

				expect(response.status()).toBe(status);
				expect(html).toContain(`data-testid="error-page-${status}"`);
				expect(html).toContain(message);
				expect(html).not.toContain(`data-testid="${getPageTestId(guardsPath)}"`);
			});
		}

		test('answer middleware that throws with 500 and the server error Page', async ({ request }) => {
			const response = await request.get(getGuardCaseHref('broken'));
			const html = await response.text();

			expect(response.status()).toBe(500);
			expect(html).toContain('data-testid="custom-500-page"');
			expect(html.includes(brokenMessage)).toBe(showsServerErrors);
		});

		test('answer the redirect case with 302 and its Location', async ({ request }) => {
			const response = await request.get(getGuardCaseHref('redirect'), { maxRedirects: 0 });

			expect(response.status()).toBe(302);
			expect(response.headers().location).toBe(guardRedirectHref);
		});

		for (const { router, path } of linkPages) {
			for (const { name, status, testId } of [
				...blockedCases.map((blocked) => ({ ...blocked, testId: `error-page-${blocked.status}` })),
				{ name: 'broken', status: 500, testId: 'custom-500-page' } as const,
			]) {
				test(`show the ${status} Page when a link is followed under the ${router}`, async ({ page }) => {
					const reports = collectReports(page);
					await load(page, path);
					const href = getGuardCaseHref(name);
					const routerRequest = page.waitForRequest(
						(request) => !request.isNavigationRequest() && request.url().endsWith(href),
					);
					const documentResponse = page.waitForResponse(
						(response) => response.request().isNavigationRequest() && response.url().endsWith(href),
					);

					await page.getByTestId(getRouteLinkTestId(href)).click();

					await routerRequest;
					expect((await documentResponse).status()).toBe(status);
					await expect(page.getByTestId(testId)).toBeVisible();
					await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === href);
					expect(withoutFailedResources(reports, status)).toEqual([]);
				});
			}

			test(`redirect a link followed under the ${router} without a document load`, async ({ page }) => {
				const reports = collectReports(page);
				await load(page, path);
				const expectSameDocument = await watchForDocumentReload(page);

				await page.getByTestId(getRouteLinkTestId(getGuardCaseHref('redirect'))).click();

				await expect(page.getByTestId('guard-result')).toHaveText('The guard redirected you here.');
				await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === guardRedirectHref);
				await expectSameDocument();
				expect(reports).toEqual([]);
			});
		}
	});

	for (const { content, path } of [
		{ content: 'an Ecopages JSX Page', path: '/patterns/middleware-jsx/' },
		{ content: 'a Lit Page', path: '/patterns/middleware-lit/' },
		{ content: 'MDX content', path: '/patterns/middleware-mdx/' },
	]) {
		test(`gives ${content} the Locals of its middleware`, async ({ page }) => {
			const reports = collectReports(page);
			await page.goto(path);
			await page.waitForLoadState('load');

			const requestId = page.getByTestId(getPageTestId(path)).getByTestId('request-id');
			await expect(requestId).toHaveText(/^[\da-f]{8}$/);
			await expect(page.locator('.shell-request')).toHaveText(`${await requestId.textContent()} GET ${path}`);
			expect(reports).toEqual([]);
		});
	}

	for (const { name, path, counter } of noncePages) {
		test.describe(`A streamed ${name} Page under a Content Security Policy`, () => {
			test('shows its late content and runs its scripts', async ({ page, request }) => {
				const reports = collectReports(page);
				const readViolations = await watchCspViolations(page);
				await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
				const gate = crypto.randomUUID();
				const navigation = page.goto(`${path}?gate=${gate}`, { waitUntil: 'commit' });
				if (streams) {
					await navigation;
					await expect(page.getByTestId('stream-stock-fallback')).toBeVisible();
					await expect(page.getByTestId('stream-stock')).toHaveCount(0);
					await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
					await expect(page.getByTestId('stream-stock-fallback')).toBeVisible();
				}

				await request.get(`/streaming/release?gate=${gate}&part=stock`);
				await navigation;

				const stock = page.getByTestId('stream-stock');
				await expect(stock).toBeVisible();
				await expect(page.getByTestId('stream-stock-fallback')).toHaveCount(0);
				await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
				await page.waitForLoadState('load');
				await stock.locator(`[data-${counter}-inc]`).click();
				await expect(stock.locator(`[data-${counter}-value]`)).toHaveText('1');
				expect(await readViolations()).toEqual([]);
				expect(reports).toEqual([]);
			});

			test('gives the inline scripts of each response the nonce of its own header', async ({ request }) => {
				const first = await readNonces(request, path);
				const second = await readNonces(request, path);

				expect(first.scripts.length).toBeGreaterThan(0);
				expect(new Set(first.scripts)).toEqual(new Set([first.header]));
				expect(new Set(second.scripts)).toEqual(new Set([second.header]));
				expect(second.header).not.toBe(first.header);
			});
		});
	}

	test.describe('The QUERY endpoint', () => {
		const search = (request: APIRequestContext, data: object) =>
			request.fetch('/api/v1/catalog/search', { method: 'QUERY', data });

		test('answers the search in its request body', async ({ request }) => {
			const response = await search(request, { text: 'json' });

			expect(response.status()).toBe(200);
			expect(response.headers()['accept-query']).toBe('application/json');
			expect(await response.json()).toEqual({
				patterns: [expect.objectContaining({ slug: 'grouped-handlers' })],
			});
		});

		test('answers 400 for a body its schema refuses', async ({ request }) => {
			expect((await search(request, { text: '' })).status()).toBe(400);
		});

		test('answers the API lab in the browser', async ({ page }) => {
			await page.goto('/api-lab/');
			await expect(page.locator('[data-api-response-viewer]')).toHaveAttribute('data-api-lab-runtime', 'mounted');

			await page.locator('[data-api-command][data-label="Catalog search"]').click();

			await expect(page.locator('[data-response-status]')).toContainText('200');
			await expect(page.locator('[data-response-body]')).toContainText('"slug": "route-middleware"');
		});
	});
}

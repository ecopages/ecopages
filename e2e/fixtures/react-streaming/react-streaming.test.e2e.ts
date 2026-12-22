import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/** A gate name no other test or retry uses, so each request settles its boundaries when its own test says so. */
const createGate = () => `gate-${crypto.randomUUID()}`;

const releaser = (request: APIRequestContext, gate: string) => async (name: string) => {
	await request.get(`/release?gate=${gate}&name=${name}`);
};

/** Collects uncaught errors, and what React reports while it hydrates, which the page bootstrap logs as a warning. */
function collectReports(page: Page): string[] {
	const reports: string[] = [];
	page.on('pageerror', (error) => reports.push(error.message));
	page.on('console', (message) => {
		if (['error', 'warning'].includes(message.type())) reports.push(message.text());
	});
	return reports;
}

/** The `useId` values of the browser, by the name of the component that asked for them. */
const browserIds = (page: Page) =>
	page
		.locator('[data-generated-id]')
		.evaluateAll((elements) =>
			Object.fromEntries(
				elements.map((element) => [
					element.getAttribute('data-generated-id'),
					element.getAttribute('data-browser-id'),
				]),
			),
		);

const readGeneratedIds = (html: string) =>
	Object.fromEntries(
		[...html.matchAll(/<i id="([^"]+)" data-generated-id="([^"]+)"/g)].map(([, id, name]) => [name, id]),
	);

const hydrated = (page: Page) => expect(page.locator('body')).toHaveAttribute('data-eco-hydrated', 'true');

async function expectCounterToWork(page: Page, name: string): Promise<void> {
	await page.getByTestId(name).click();
	await expect(page.getByTestId(name)).toHaveText('1');
}

test.describe('Streamed React Pages', () => {
	test('shows each fallback until its content settles, and hydrates once all of it is there', async ({
		page,
		request,
	}) => {
		const reports = collectReports(page);
		const gate = createGate();
		const release = releaser(request, gate);
		const documentResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/report/');
		await page.goto(`/report/?gate=${gate}`, { waitUntil: 'commit' });

		await expect(page.getByTestId('first-fallback')).toBeVisible();
		await expect(page.getByTestId('outer-fallback')).toBeVisible();
		await release('outer');
		await expect(page.getByTestId('outer')).toBeVisible();
		await expect(page.getByTestId('inner-fallback')).toBeVisible();
		await release('inner');
		await expect(page.getByTestId('outer').getByTestId('inner')).toBeVisible();
		await expect(page.getByTestId('first-fallback')).toBeVisible();
		await expect(page.locator('body')).not.toHaveAttribute('data-eco-hydrated');
		await release('first');

		await expect(page.getByTestId('first')).toBeVisible();
		await hydrated(page);
		await expect(page.locator('[data-testid$="-fallback"]')).toHaveCount(0);
		await expectCounterToWork(page, 'shell-counter');
		await expectCounterToWork(page, 'late-counter');

		const ids = readGeneratedIds(await (await documentResponse).text());
		expect(Object.keys(ids).sort()).toEqual(['late', 'nested', 'shell']);
		await expect.poll(() => browserIds(page)).toEqual(ids);
		expect(reports).toEqual([]);
	});

	test('keeps the content of the Page and of the Html template apart', async ({ page, request }) => {
		const reports = collectReports(page);
		const gate = createGate();
		const release = releaser(request, gate);
		await page.goto(`/report/?gate=${gate}&footer=1`, { waitUntil: 'commit' });

		await expect(page.getByTestId('footer-fallback')).toBeVisible();
		await release('footer');
		await expect(page.getByTestId('footer')).toBeVisible();
		await expect(page.getByTestId('first-fallback')).toBeVisible();
		for (const name of ['first', 'outer', 'inner']) await release(name);
		await hydrated(page);

		await expect(page.locator('section [data-testid="first"]')).toBeVisible();
		await expect(page.locator('section [data-testid="footer"]')).toHaveCount(0);
		await expect(page.getByTestId('footer')).toBeVisible();
		await expectCounterToWork(page, 'late-counter');
		expect(reports).toEqual([]);
	});

	test('retries a boundary that failed on the server in the browser', async ({ page }) => {
		await page.goto('/report/?failing=1');

		await expect(page.getByTestId('failing')).toHaveText('Retried content');
		await expect(page.getByTestId('first')).toBeVisible();
		await expectCounterToWork(page, 'late-counter');
	});

	test('renders a boundary in the browser whose Foreign Component failed on the server', async ({
		page,
		request,
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const gate = createGate();
		const release = releaser(request, gate);
		await page.goto(`/dropped/?gate=${gate}`, { waitUntil: 'commit' });
		await expect(page.getByTestId('lost-fallback')).toBeVisible();

		for (const name of ['sheet', 'lost', 'nested', 'second-part']) await release(name);
		await release('last');

		await expect(page.getByTestId('last')).toBeVisible();
		await expect(page.locator('body')).not.toHaveAttribute('data-eco-hydrated');
		await expect(page.getByTestId('last')).toHaveCSS('color', 'rgb(1, 2, 3)');
		await expect(page.getByTestId('last')).toHaveCSS('background-color', 'rgb(7, 8, 9)');
		await expect(page.getByTestId('last')).toHaveCSS('outline-color', 'rgb(10, 11, 12)');
		const hoisted = page.locator(
			'head > link[data-precedence="low"] + link[data-precedence="low"] + style[data-precedence="high"]',
		);
		await expect(hoisted).toHaveCount(1);
		await release('end');
		await hydrated(page);
		await expect(hoisted).toHaveCount(1);
		await expect(page.locator('link[data-precedence], style[data-precedence]')).toHaveCount(3);
		for (const name of ['lost', 'nested', 'first-part', 'second-part', 'last']) {
			await expect(page.locator(`section [data-testid="${name}"]`)).toHaveCount(1);
			await expect(page.locator(`section [data-testid="${name}"]`)).toBeVisible();
		}
		await expect(page.locator('[data-testid$="-fallback"]')).toHaveCount(0);
		await expectCounterToWork(page, 'last-counter');
		expect(errors).toEqual([]);
	});

	test('answers 404 when the Page throws NotFound before the first bytes', async ({ request }) => {
		expect((await request.get('/missing/')).status()).toBe(404);
	});

	test('shows the content in place when a link leads to the Page', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/');
		await hydrated(page);

		await page.getByTestId('nav-report').click();

		await expect(page.getByTestId('first')).toBeVisible();
		await expect(page.locator('[data-testid="outer"] [data-testid="inner"]')).toBeVisible();
		await expectCounterToWork(page, 'late-counter');
		expect(reports).toEqual([]);
	});

	for (const path of ['/nonce/', '/nonce-finished/']) {
		test(`replays a form submitted early under a policy that allows scripts by nonce: ${path}`, async ({
			page,
			request,
		}) => {
			const reports = collectReports(page);
			const gate = createGate();
			const pageModule = Promise.withResolvers<void>();
			await page.route('**/*.js', async (route) => {
				await pageModule.promise;
				await route.continue();
			});
			if (path === '/nonce-finished/') await releaser(request, gate)('form');
			const response = await page.goto(`${path}?gate=${gate}`, { waitUntil: 'commit' });
			expect(response!.headers()['content-security-policy']).toContain("'nonce-");

			if (path === '/nonce/') {
				await expect(page.getByTestId('form-fallback')).toBeVisible();
				await expect
					.poll(() => page.evaluate(() => document.documentElement.innerHTML.includes('$$reactFormReplay')))
					.toBe(true);
			}
			await page.getByRole('button', { name: 'Send' }).click();
			await expect(page.getByTestId('sent')).toHaveText('Sent nothing');
			await releaser(request, gate)('form');
			pageModule.resolve();

			await expect(page.getByTestId('sent')).toHaveText('Sent Ada');
			await expect(page.getByTestId('form-content')).toHaveCount(1);
			await expect(page.getByTestId('form-content')).toBeVisible();
			expect(reports).toEqual([]);
		});
	}
});

test.describe('React Pages with Kita Components in their Layouts', () => {
	for (const path of ['/finished/', '/mixed/']) {
		test(`hydrates ${path} as one tree, with the ids and Kita markup the server rendered`, async ({
			page,
			request,
		}) => {
			const reports = collectReports(page);
			const gate = createGate();
			const documentResponse = page.waitForResponse((response) => new URL(response.url()).pathname === path);
			if (path === '/finished/') await releaser(request, gate)('mixed');
			await page.goto(`${path}?gate=${gate}`, { waitUntil: 'commit' });
			if (path === '/mixed/') {
				await expect(page.getByTestId('mixed-fallback')).toBeVisible();
				await expect(page.locator('[data-kita="inner"]')).toBeVisible();
				await releaser(request, gate)('mixed');
			}
			await hydrated(page);

			const ids = readGeneratedIds(await (await documentResponse).text());
			expect(Object.keys(ids).sort()).toEqual(['inner', 'late', 'outer', 'page']);
			expect(new Set(Object.values(ids)).size).toBe(4);
			await expect.poll(() => browserIds(page)).toEqual(ids);
			await expect(page.getByRole('heading')).toHaveText('Streaming site');
			for (const label of ['outer', 'page', 'late', 'inner']) {
				await expect(page.locator(`[data-kita="${label}"]`)).toHaveCount(1);
				await expect(page.locator(`[data-kita="${label}"]`)).toBeVisible();
			}
			for (const counter of ['outer-counter', 'page-counter', 'late-counter']) {
				await expectCounterToWork(page, counter);
			}
			expect(reports).toEqual([]);
		});
	}
});

test('keeps the fallback of a Kita boundary whose React Component failed, and shows the next one', async ({
	page,
	request,
}) => {
	const reports = collectReports(page);
	const gate = createGate();
	const release = releaser(request, gate);
	await page.goto(`/dropped-kita/?gate=${gate}`, { waitUntil: 'commit' });
	await expect(page.getByTestId('last-fallback')).toBeVisible();

	for (const name of ['lost', 'nested', 'last']) await release(name);

	await expect(page.locator('section [data-testid="last"]')).toBeVisible();
	await page.waitForLoadState('load');
	await expect(page.getByTestId('lost-fallback')).toBeVisible();
	await expect(page.getByText(/Lost content|Nested content/)).toHaveCount(0);
	expect(reports).toEqual([]);
});

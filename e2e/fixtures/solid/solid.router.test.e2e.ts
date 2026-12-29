import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { isSameDocument, markDocument } from './dev-test.ts';
import { traverseBeforeScriptsRun } from '../../utils/traverse-before-start.ts';
import { expectCounter, hydrated } from './solid-page.ts';

const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const readCleanups = (page: Page) => page.evaluate(() => (window as unknown as { cleanups?: string[] }).cleanups ?? []);

async function open(page: Page, path: string): Promise<void> {
	await page.goto(path);
	await hydrated(page);
	await markDocument(page);
}

/** Checks that everything on the routed Page `name` answers, and that it reads the context of the live Layout. */
async function expectWorks(page: Page, name: string, contextCount: number): Promise<void> {
	await expect(page.getByTestId(`page-${name}`)).toBeVisible();
	await expect(page.getByTestId(`context-${name}`)).toHaveText(`${name} sees ${contextCount}`);
	await page.getByTestId(`context-${name}`).click();
	await expect(page.getByTestId(`context-${name}`)).toHaveText(`${name} sees ${contextCount + 1}`);
	await expect(page.getByTestId('outer-count')).toHaveText(`${contextCount + 1}`);
	await expectCounter(page, `count-${name}`, 0);
	await expectCounter(page, `react-${name}`, 0);
	await expectCounter(page, `lit-${name}`, 0);
	await expectCounter(page, `lazy-${name}`, 0);
	await expectCounter(page, `late-count-${name}`, 0);
}

test.describe('The Solid client router', () => {
	test('keeps the shared Layouts, their DOM and context, and gives them their new props', async ({ page }) => {
		const reports = collectReports(page);
		await open(page, '/routed/a/');
		await expectWorks(page, 'a', 0);
		await expectCounter(page, 'outer', 0);
		await expectCounter(page, 'inner', 0);
		await page.getByTestId('field').fill('typed');

		await link(page, 'b').click();
		await expect(page).toHaveURL('/routed/b/');
		await expect(page).toHaveTitle('Routed b');
		await expect(page.getByTestId('title')).toHaveText('Title b');
		await expect(page.getByTestId('note')).toHaveText('Note b');
		await expectWorks(page, 'b', 1);
		await expect(page.getByTestId('page-a')).toHaveCount(0);
		await expect(page.getByTestId('field')).toHaveValue('typed');
		await expectCounter(page, 'inner', 1);
		expect(await readCleanups(page)).toEqual(['a']);

		await link(page, 'c').click();
		await expect(page.getByTestId('title')).toHaveText('Title c');
		await expectWorks(page, 'c', 2);
		await expect(page.getByTestId('inner')).toHaveCount(0);

		await link(page, 'a').click();
		await expectWorks(page, 'a', 3);
		await expectCounter(page, 'inner', 0);
		await expectCounter(page, 'outer', 1);
		await expect(page.getByTestId('field')).toHaveValue('typed');
		expect(await readCleanups(page)).toEqual(['a', 'b', 'c']);
		expect(await isSameDocument(page)).toBe(true);
		expect(reports).toEqual([]);
	});

	test('renders the next Page once where a Layout moves its children with a prop', async ({ page }) => {
		const reports = collectReports(page);
		await open(page, '/routed/a/');
		await expectCounter(page, 'inner', 0);

		await link(page, 'aside').click();
		await expect(page.locator('aside').getByTestId('page-aside')).toBeVisible();
		await expectWorks(page, 'aside', 0);
		await expectCounter(page, 'inner', 1);
		await link(page, 'b').click();
		await expect(page.locator('aside')).toHaveCount(0);
		await expectWorks(page, 'b', 1);

		expect(await readCleanups(page)).toEqual(['a', 'aside']);
		expect(await isSameDocument(page)).toBe(true);
		expect(reports).toEqual([]);
	});

	test('knows the Page another router brought in', async ({ page }) => {
		await open(page, '/routed/a/');
		await link(page, 'plain').click();
		await expect(page.getByRole('heading', { name: 'plain' })).toBeVisible();
		await page.evaluate(() => {
			const next = document.createElement('a');
			next.href = '/routed/b/';
			next.textContent = 'to b';
			document.body.append(next);
		});
		await link(page, 'to b').click();
		await expect(page.getByTestId('page-b')).toBeVisible();
		await hydrated(page);
		const requests: string[] = [];
		page.on('request', (request) => requests.push(request.url()));

		await page.evaluate(() => {
			history.pushState(null, '', '#one');
			history.pushState(null, '', '#two');
		});
		await page.goBack();

		await expect(page).toHaveURL('/routed/b/#one');
		await expectWorks(page, 'b', 0);
		expect(requests.filter((url) => url.endsWith('/routed/b/'))).toEqual([]);
		expect(await isSameDocument(page)).toBe(true);
	});

	test('follows the history, and replaces an entry when asked to', async ({ page }) => {
		await open(page, '/routed/a/');
		await expectCounter(page, 'outer', 0);
		await page.getByTestId('go').click();
		await expect(page.getByTestId('page-b')).toBeVisible();
		await page.getByTestId('replace').click();
		await expect(page.getByTestId('page-c')).toBeVisible();

		await page.goBack();
		await expect(page).toHaveURL('/routed/a/');
		await expectWorks(page, 'a', 0);
		await page.goForward();
		await expect(page).toHaveURL('/routed/c/');
		await expectWorks(page, 'c', 1);
		await expectCounter(page, 'outer', 1);
		expect(await isSameDocument(page)).toBe(true);
	});

	test('shows the last of two links, and says while it navigates', async ({ page }) => {
		await open(page, '/routed/a/');
		const { promise, resolve } = Promise.withResolvers<void>();
		await page.route('**/routed/b/', async (route) => {
			await promise;
			await route.continue().catch(() => undefined);
		});
		await expect(page.getByTestId('navigating')).toHaveText('idle');
		await link(page, 'b').click();
		await expect(page.getByTestId('navigating')).toHaveText('navigating');
		await link(page, 'c').click();
		await expect(page.getByTestId('page-c')).toBeVisible();
		resolve();
		await expect(page.getByTestId('navigating')).toHaveText('idle');
		await expectWorks(page, 'c', 0);
		await expect(page).toHaveURL('/routed/c/');
		expect(await isSameDocument(page)).toBe(true);
	});

	test('renders the current Page when a Layout shows its children again', async ({ page }) => {
		await open(page, '/routed/a/');
		await link(page, 'b').click();
		await expect(page.getByTestId('page-b')).toBeVisible();
		await page.getByTestId('hide').click();
		await expect(page.getByTestId('page-b')).toHaveCount(0);
		await page.getByTestId('hide').click();
		await expectWorks(page, 'b', 0);

		await page.getByTestId('hide').click();
		await expect(page.getByTestId('page-b')).toHaveCount(0);
		await link(page, 'c').click();
		await expectWorks(page, 'c', 0);
		expect(await isSameDocument(page)).toBe(true);
	});

	test('swaps a Page with other Layouts, and has the browser load a link that asks for it', async ({ page }) => {
		await open(page, '/routed/a/');
		await expectCounter(page, 'outer', 0);
		await link(page, 'finished').click();
		await expect(page.getByTestId('page-counter')).toBeVisible();
		await hydrated(page);
		await expectCounter(page, 'page-counter', 3);
		await expectCounter(page, 'layout-counter', 0);
		await expect(page.getByTestId('outer-count')).toHaveCount(0);
		expect(await isSameDocument(page)).toBe(true);

		await page.goBack();
		await expect(page.getByTestId('page-a')).toBeVisible();
		await hydrated(page);
		await expectWorks(page, 'a', 0);
		await link(page, 'reload b').click();
		await expect(page.getByTestId('page-b')).toBeVisible();
		expect(await isSameDocument(page)).toBe(false);
	});

	test('hands the page to the router of the next one and back', async ({ page }) => {
		const reports = collectReports(page);
		await open(page, '/routed/a/');
		await link(page, 'react').click();
		await expectCounter(page, 'react-page', 0);
		await expect(page.locator('eco-solid-root')).toHaveCount(0);
		expect(await readCleanups(page)).toEqual(['a']);

		await link(page, 'a').click();
		await expect(page.getByTestId('page-a')).toBeVisible();
		await hydrated(page);
		await expectWorks(page, 'a', 0);

		await link(page, 'plain').click();
		await expect(page.getByRole('heading', { name: 'plain' })).toBeVisible();
		await expect(page.locator('eco-solid-root')).toHaveCount(0);
		await page.goBack();
		await expect(page.getByTestId('page-a')).toBeVisible();
		await hydrated(page);
		await expectWorks(page, 'a', 0);
		await link(page, 'b').click();
		await expectWorks(page, 'b', 1);
		expect(await isSameDocument(page)).toBe(true);
		expect(reports).toEqual([]);
	});

	test('loads the document of a Page that fails in the browser', async ({ page }) => {
		await open(page, '/routed/a/');
		await link(page, 'failing').click();
		await expect(page.getByTestId('page-failing')).toHaveText('From the server');
		await expect(page).toHaveURL('/routed/failing/');
		expect(await isSameDocument(page)).toBe(false);
		await page.goBack();
		await expect(page.getByTestId('page-a')).toBeVisible();
	});

	for (const [name, testId] of [
		['b', 'page-b'],
		['react', 'react-page'],
	] as const) {
		test(`shows the Page of the URL when the visitor goes back from ${name}, or forward to it, before the router starts`, async ({
			page,
		}) => {
			await open(page, '/routed/a/');
			await link(page, name).click();
			await expect(page.getByTestId('page-a')).toHaveCount(0);
			await expect(page.getByTestId(testId)).toBeVisible();

			await traverseBeforeScriptsRun(page, 'back');
			await expect(page).toHaveURL('/routed/a/');
			await expect(page.getByTestId('page-a')).toBeVisible();
			await expect(page.getByTestId(testId)).toHaveCount(0);

			await traverseBeforeScriptsRun(page, 'forward');
			await expect(page).toHaveURL(`/routed/${name}/`);
			await expect(page.getByTestId(testId)).toBeVisible();
			await expect(page.getByTestId('page-a')).toHaveCount(0);
		});
	}

	test('hydrates the next Page under a content security policy with a nonce', async ({ page }) => {
		const reports = collectReports(page);
		await open(page, '/nonce/');
		await expectCounter(page, 'layout-counter', 0);
		await expectCounter(page, 'page-counter', 3);
		await page.evaluate(() => {
			const next = document.createElement('a');
			next.href = '/nonce/?next';
			next.textContent = 'next';
			document.body.append(next);
		});
		await link(page, 'next').click();
		await expect(page).toHaveURL('/nonce/?next');
		await expectCounter(page, 'page-counter', 3);
		await expectCounter(page, 'inner-counter', 0);
		await expectCounter(page, 'layout-counter', 1);
		expect(await isSameDocument(page)).toBe(true);
		expect(reports).toEqual([]);
	});
});

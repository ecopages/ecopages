import type { Page } from '@playwright/test';
import { expect, test } from '../../../e2e/app-fixture.ts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { browserFiles, browserScripts, connectionOf, hydrate, pathOf, SERVER_ONLY_TEXT, watch } from './helpers';

const allFromServer = (page: Page) =>
	page
		.locator('[data-part], [data-part] li')
		.evaluateAll((elements) =>
			elements.every((element) => (element as Element & { fromServer?: boolean }).fromServer === true),
		);

test('a hydrated page keeps the elements the server rendered for a part', async ({ page }) => {
	const problems = await watch(page);
	await page.goto('/server-part/');
	await hydrate(page);
	await expect(page.locator('[data-part="1"] li')).toHaveCount(200);
	expect(await allFromServer(page)).toBe(true);
	await expect(page.locator('.stock-report')).toHaveCSS('border-top-width', '1px');
	expect(problems).toEqual([]);
});

test('a client navigation shows the HTML of the next part and reloads nothing', async ({ page }) => {
	const problems = await watch(page);
	await page.goto('/stock/1/');
	await hydrate(page);
	const count = await page.getByTestId('counter').textContent();
	await page.evaluate(() => ((window as Window & { sameDocument?: boolean }).sameDocument = true));
	for (const [id, name] of [
		['2', 'Lamp'],
		['3', 'Chair'],
		['2', 'Lamp'],
	]) {
		await page.getByTestId(`product-${id}`).click();
		await expect(page.locator(`[data-part="${id}"] h2`)).toContainText(name);
		await expect(page.locator(`[data-part="${id}"] li`)).toHaveCount(20);
		await expect(page.locator('[data-part]')).toHaveCount(1);
	}
	await page.goBack();
	await expect(page.locator('[data-part="3"] h2')).toContainText('Chair');
	expect(await page.evaluate(() => (window as Window & { sameDocument?: boolean }).sameDocument)).toBe(true);
	await expect(page.getByTestId('counter')).toHaveText(count ?? '');
	expect(problems).toEqual([]);
});

test('no script or source map in the build holds the code of a part, a function or the database module', ({ app }) => {
	const scripts = browserFiles(app.dir, /\.(?:m?js|map|css|json)$/);
	const holds = (text: string) => [...scripts].filter(([, code]) => code.includes(text)).map(([file]) => file);
	expect(holds('Clicked')).not.toEqual([]);
	expect(Object.fromEntries(SERVER_ONLY_TEXT.map((text) => [text, holds(text)]))).toEqual(
		Object.fromEntries(SERVER_ONLY_TEXT.map((text) => [text, []])),
	);
});

test('a function returns data, runs on the database the page uses, and refuses a signed-out caller', async ({
	page,
}) => {
	await page.goto('/server-function/');
	await hydrate(page);
	const answer = page.getByTestId('answer');
	await page.getByRole('button', { name: 'Rename' }).click();
	await expect(answer).toHaveText('401 renameProduct: Unauthorized');
	await page.getByRole('button', { name: 'Sign in as Ben' }).click();
	await page.getByRole('button', { name: 'Rename' }).click();
	await expect(answer).toHaveText('403 renameProduct: Forbidden');
	await page.getByRole('button', { name: 'Server time' }).click();
	await expect(answer).toContainText('"now":"20');
	await page.getByRole('button', { name: 'Sign in as Ana' }).click();
	await page.getByRole('button', { name: 'Rename' }).click();
	await expect(answer).toContainText('"saved":true,"name":"Teapot","by":"ana"');
	const connection = await connectionOf(page);
	await page.getByRole('link', { name: 'Server part' }).click();
	await expect(page.locator('[data-part="1"] h2')).toContainText('Teapot');
	expect(await connectionOf(page)).toBe(connection);
});

test('the gates refuse each bad call', async ({ page }) => {
	await page.goto('/gates/');
	await hydrate(page);
	for (const [name, status] of [
		['Unknown function', '404'],
		['Not signed in', '401'],
		['Not an editor', '403'],
		['Invalid input', '400'],
		['Body too large', '413'],
		['Error on the server', '500'],
		['Takes too long', '504'],
	]) {
		await page.getByRole('button', { name }).click();
		await expect(page.getByTestId(name)).toContainText(status);
		await expect(page.getByTestId(name)).not.toContainText('SECRET');
	}
});

test('a page of another site cannot call a function, whatever the function allows', async ({
	app,
	page,
	request,
	baseURL,
}) => {
	const path = pathOf(app.dir, 'serverTime');
	expect((await request.post(path, { headers: { 'Sec-Fetch-Site': 'same-origin' }, data: {} })).status()).toBe(200);
	expect((await request.post(path, { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status()).toBe(415);
	const refused: Record<string, string>[] = [
		{ 'Sec-Fetch-Site': 'cross-site' },
		{ Origin: 'https://evil.test' },
		{ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://partner.test' },
		{},
	];
	for (const headers of refused) {
		expect((await request.post(path, { headers })).status()).toBe(403);
	}
	expect((await request.get(path)).status()).toBe(404);
	expect(
		(await request.post('/_eco/server/__proto__', { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status(),
	).toBe(404);

	const otherSite = new URL(baseURL!);
	otherSite.hostname = 'other.localhost';
	await page.goto(otherSite.href);
	const answer = page.waitForResponse((response) => response.url().endsWith(path));
	await page.evaluate(
		(url) => void fetch(url, { method: 'POST', mode: 'no-cors', body: '{}' }).catch(() => {}),
		`${baseURL}${path}`,
	);
	expect((await answer).status()).toBe(403);
});

test('a part and a function of a linked workspace package work, and their code stays on the server', async ({
	app,
	page,
}) => {
	const problems = await watch(page);
	await page.goto('/shared-package/');
	await expect(page.getByTestId('order-note')).toHaveText('Order 7, written by a shared package.');
	await hydrate(page);
	await page.getByRole('button', { name: 'Order status' }).click();
	await expect(page.getByTestId('order-status')).toHaveText(
		'{"order":7,"status":"packed","from":"SHARED_SERVER_ONLY"}',
	);
	for (const [file, code] of browserScripts(app.dir)) {
		expect(code, file).not.toContain('SHARED_SERVER_ONLY');
		expect(code, file).not.toContain('written by a shared package');
	}
	expect(problems).toEqual([]);
});

test('a function no script of the app calls has no endpoint, and the build lists the ones that do', async ({
	app,
	request,
}) => {
	const registry = readFileSync(path.join(app.dir, '.eco/react-server/server-functions.js'), 'utf8');
	const uncalled = /"([0-9a-f]{16})"[^\n]*\.cancelOrder/.exec(registry)?.[1];
	expect(uncalled).toBeDefined();
	const call = async (path: string) =>
		(await request.post(path, { headers: { 'Sec-Fetch-Site': 'same-origin' }, data: { order: 7 } })).status();
	expect(await call(`/_eco/server/${uncalled}`)).toBe(404);
	expect(await call(pathOf(app.dir, 'orderStatus'))).toBe(200);
	const { functions } = JSON.parse(readFileSync(path.join(app.dir, 'dist/server/server-functions.json'), 'utf8')) as {
		functions: { name: string; file: string; callers: string | string[]; checksInput: boolean }[];
	};
	expect(functions.map(({ name }) => name).sort()).toEqual([
		'BrokenRefresh',
		'ForeignOnRefresh',
		'LazyPart',
		'LiveStock',
		'OrderPanel',
		'SlowReport',
		'failOnPurpose',
		'loadCard',
		'loadForeign',
		'loadLazyCards',
		'neverAnswers',
		'orderStatus',
		'renameProduct',
		'serverTime',
	]);
	const callersOf = (wanted: string) => functions.find(({ name }) => name === wanted);
	expect(callersOf('renameProduct')).toMatchObject({ callers: ['requireEditor'] });
	expect(callersOf('OrderPanel')).toMatchObject({ callers: ['requireUser'], checksInput: true });
	expect(callersOf('serverTime')).toMatchObject({ callers: 'anyone' });
});

test('a refresh is for a signed-in person, and only for their own order', async ({ page }) => {
	await page.goto('/own-order/');
	await hydrate(page);
	const own = page.getByTestId('order-7');
	const other = page.getByTestId('order-8');
	const packed = Number(await own.getByTestId('packed').textContent());
	await own.getByTestId('refresh').click();
	await expect(own.getByTestId('refresh-problem')).toContainText('Unauthorized');
	await page.getByRole('button', { name: 'Sign in as Ana' }).click();
	const before = await other.getByTestId('packed').textContent();
	await own.getByTestId('refresh').click();
	await expect(own.getByTestId('packed')).toHaveText(String(packed + 1));
	await other.getByTestId('refresh').click();
	await expect(other.getByTestId('refresh-problem')).toContainText('No such order');
	await expect(other.getByTestId('packed')).toHaveText(before ?? '');
});

test('a call drops the pages the router kept, so none hides what it changed', async ({ page }) => {
	await page.goto('/server-function/');
	await hydrate(page);
	const starts: string[] = [];
	page.on('request', (request) => {
		if (new URL(request.url()).pathname === '/') starts.push(request.method());
	});
	const visitStartAndReturn = async () => {
		await page.getByRole('link', { name: 'Start', exact: true }).click();
		await page.waitForURL((url) => url.pathname === '/');
		await page.getByRole('link', { name: 'Server function', exact: true }).click();
		await expect(page.getByRole('button', { name: 'Server time' })).toBeVisible();
	};
	await visitStartAndReturn();
	await visitStartAndReturn();
	expect(starts).toEqual(['GET']);

	await page.getByRole('button', { name: 'Server time' }).click();
	await expect(page.getByTestId('answer')).toContainText('"now":"20');
	await visitStartAndReturn();
	expect(starts).toEqual(['GET', 'GET']);
});

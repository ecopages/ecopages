import { pageRequest } from '../../../e2e/base-test.ts';
import { expect, test, type App } from '../../../e2e/app-fixture.ts';
import type { Page } from '@playwright/test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createDeclaredId } from '../../../packages/integrations/react/src/server/build/find-calls.ts';
import { hydrate, SERVER_ONLY_TEXT, watch } from './helpers';

const originals = new Map<string, string>();

function editFile(target: string, from: string, to: string): void {
	const code = readFileSync(target, 'utf8');
	if (!originals.has(target)) originals.set(target, code);
	expect(code).toContain(from);
	writeFileSync(target, code.replace(from, to));
}

const edit = (app: App, file: string, from: string, to: string): void =>
	editFile(path.join(app.dir, 'src', file), from, to);

/** Puts back each edited file, if any. */
function restoreFiles(): boolean {
	const edited = originals.size > 0;
	for (const [file, code] of originals) writeFileSync(file, code);
	originals.clear();
	return edited;
}

test.afterEach(async () => {
	if (restoreFiles()) await new Promise((resolve) => setTimeout(resolve, 1000));
});

/**
 * Calls the server function until the page shows `answer`.
 *
 * @remarks
 * A file written just before, by this test or put back by the last one, can still reload the page, which drops an answer
 * that was there or on its way.
 */
async function callServerTime(page: Page, answer: string): Promise<void> {
	await expect(async () => {
		await page.getByRole('button', { name: 'Server time' }).click();
		await expect(page.getByTestId('answer')).toContainText(answer, { timeout: 300 });
	}).toPass();
}

const markDocument = () => void ((window as Window & { sameDocument?: boolean }).sameDocument = true);
const isSameDocument = () => (window as Window & { sameDocument?: boolean }).sameDocument === true;

/** They run before the first edit: a file put back after a test can still reload the page of the next one. */
for (const [path, name] of [
	['/library/', 'a use client file in a part'],
	['/slot/', 'a page inside a part'],
	['/shared-package/', 'a part of a workspace package'],
] as const) {
	test(`${name} hydrates without a warning in development`, async ({ page }) => {
		const problems = await watch(page);
		await page.goto(path);
		await hydrate(page);
		if (path === '/library/') {
			await page.getByTestId('toggle-light').click();
			await expect(page.getByTestId('toggle-light')).toHaveText('light is on');
		}
		if (path === '/shared-package/') {
			await page.getByRole('button', { name: 'Order status' }).click();
			await expect(page.getByTestId('order-status')).toContainText('packed');
		}
		expect(problems).toEqual([]);
	});
}

test('files with their own server imports work, and none of their code is served', async ({ page }) => {
	const problems = await watch(page);
	const served: Promise<string>[] = [];
	page.on('response', (response) => {
		if (response.request().resourceType() === 'script') served.push(response.text().catch(() => ''));
	});
	await page.goto('/server-function/');
	await hydrate(page);
	await page.getByRole('button', { name: 'Server time' }).click();
	await expect(page.getByTestId('answer')).toContainText('"now":"20');
	await page.goto('/server-part/');
	await hydrate(page);
	await expect(page.getByTestId('seal')).toHaveText(/^[0-9a-f]{64}$/);
	const scripts = (await Promise.all(served)).join('\n');
	expect(scripts).toContain('serverFunctionReference');
	for (const text of SERVER_ONLY_TEXT) expect(scripts).not.toContain(text);
	expect(problems).toEqual([]);
});

test('an edit to a plain part shows, and the page keeps its state', async ({ page, app }) => {
	const problems = await watch(page);
	await page.goto('/server-part/');
	await hydrate(page);
	const count = await page.getByTestId('counter').textContent();
	await page.evaluate(markDocument);
	edit(app, 'parts/stock-report.tsx', '} left', '} in stock');
	await expect(page.locator('[data-part="1"] h2')).toContainText('in stock');
	expect(await page.evaluate(isSameDocument)).toBe(true);
	await expect(page.getByTestId('counter')).toHaveText(count ?? '');
	expect(problems).toEqual([]);
});

test('an edit to a part with a client component shows, and the component keeps its count', async ({ page, app }) => {
	const problems = await watch(page);
	await page.goto('/control/');
	await hydrate(page);
	const stepper = page.getByTestId('stepper-in-part');
	await stepper.click();
	await stepper.click();
	await page.evaluate(markDocument);
	edit(app, 'parts/live-stock.tsx', '</strong> left', '</strong> in stock');
	await expect(page.getByTestId('live-stock')).toContainText('in stock');
	await expect(stepper).toHaveText('in-part: 2');
	edit(app, 'controls/stepper.tsx', '{label}: {count}', '{label} counts {count}');
	await expect(stepper).toHaveText('in-part counts 2');
	expect(await page.evaluate(isSameDocument)).toBe(true);
	expect(problems).toEqual([]);
});

test('an error in a part is shown, and its fix recovers with no restart', async ({ page, app }) => {
	await page.goto('/control/');
	await hydrate(page);
	edit(
		app,
		'parts/live-stock.tsx',
		'const product = await db.sellOne(productId);',
		"throw new Error('BROKEN_PART');",
	);
	await expect(page.locator('html')).toContainText('BROKEN_PART');
	await expect(page.getByTestId('live-stock')).toContainText('left');
	const target = path.join(app.dir, 'src/parts/live-stock.tsx');
	writeFileSync(target, originals.get(target)!.replace('</strong> left', '</strong> after the fix'));
	await expect(page.getByTestId('live-stock')).toContainText('after the fix');
	const response = await page.goto('/control/');
	expect(response?.status()).toBe(200);
});

test('an edit to a server function runs on the next call', async ({ page, app }) => {
	await page.goto('/server-function/');
	await hydrate(page);
	await callServerTime(page, '"now"');
	edit(app, 'functions/product.ts', '{ now:', '{ edited: true, now:');
	await callServerTime(page, '"edited":true');
});

test('a function added while the server runs answers its first call', async ({ page, app }) => {
	await page.goto('/server-function/');
	await hydrate(page);
	await callServerTime(page, '"now"');
	const reloaded = page.waitForEvent('load');
	edit(
		app,
		'functions/product.ts',
		'export const serverTime',
		'export const addedLater = serverFunction({ middleware: [anyone], handler: () => ({ added: true }) });\n\nexport const serverTime',
	);
	edit(app, 'controls/rename-form.tsx', 'renameProduct, serverTime', 'addedLater, renameProduct');
	edit(
		app,
		'controls/rename-form.tsx',
		'run(() => serverTime())}>\n\t\t\t\tServer time',
		'run(() => addedLater())}>\n\t\t\t\tAdded later',
	);
	await reloaded;
	await expect(page.getByRole('button', { name: 'Added later' })).toBeVisible();
	await hydrate(page);
	await page.getByRole('button', { name: 'Added later' }).click();
	await expect(page.getByTestId('answer')).toHaveText('{"added":true}');
});

test('a mistake the build refuses names its place', async ({ page, app }) => {
	await page.goto('/server-part/');
	await hydrate(page);
	edit(app, 'parts/stock-report.tsx', '<ul>', '<ul onClick={() => {}}>');
	await expect(page.locator('html')).toContainText(
		/stock-report\.tsx:\d+:\d+: StockReport uses onClick on <ul>.*island: true/,
	);
	await expect(page.locator('[data-part="1"] li')).toHaveCount(200);
});

test('browser code the build cannot read is an error of the page, not a dead button', async ({ page, app }) => {
	await page.goto('/server-part/');
	await hydrate(page);
	edit(app, 'parts/stock-report.tsx', '<ul>', '<ul {...{ onClick: () => {} }}>');
	await expect(async () => {
		const response = await pageRequest(page).get('/server-part/');
		expect(response.status()).toBe(500);
		expect(await response.text()).toMatch(/StockReport uses onClick on .{0,8}ul.*island: true/s);
	}).toPass();
});

test('a control that imports the server package is an error that names the file', async ({ page, app }) => {
	await page.goto('/server-part/');
	await hydrate(page);
	edit(
		app,
		'controls/counter.tsx',
		"import { useState } from 'react';",
		"import { useState } from 'react';\nimport { serverFunction } from '@ecopages/react/server';\n\nexport const open = serverFunction;",
	);
	await expect(page.locator('html')).toContainText(
		/counter\.tsx brings '@ecopages\/react\/server' into browser code/,
	);
});

test('a secrets file works in a server function, and is an error for browser code that reaches it', async ({
	page,
	app,
}) => {
	const secrets = path.join(app.dir, 'src/data/.env.json');
	const chain = path.join(app.dir, 'src/data/token.ts');
	writeFileSync(secrets, '{"token":"SECRET_IN_A_FILE"}');
	writeFileSync(chain, "export { token } from './.env.json';\n");
	try {
		edit(
			app,
			'functions/product.ts',
			"import { connection, db } from '../data/db';",
			"import { connection, db } from '../data/db';\nimport secrets from '../data/.env.json';",
		);
		edit(
			app,
			'functions/product.ts',
			'({ now: new Date().toISOString() })',
			'({ now: new Date().toISOString(), length: secrets.token.length })',
		);
		await page.goto('/server-function/');
		await hydrate(page);
		await callServerTime(page, '"length":16');
		edit(
			app,
			'controls/counter.tsx',
			"import { useState } from 'react';",
			"import { useState } from 'react';\nimport { token } from '../data/token';\n\nexport const shown = token;",
		);
		await expect(page.locator('html')).toContainText('Browser code uses files that can hold secrets');
		await expect(page.locator('html')).toContainText('src/data/token.ts imports src/data/.env.json');
		await expect(page.locator('html')).not.toContainText('SECRET_IN_A_FILE');
	} finally {
		rmSync(secrets);
		rmSync(chain);
	}
});

/** How long an edit of a linked package may take to show, since each one restarts the dev server. */
const RESTART_TIMEOUT_MS = 25_000;

test('an edit to a part and a function of a linked workspace package shows', async ({ page, app }) => {
	test.setTimeout(180_000);
	const packageDir = app.linkedPackages['playground-react-server-shared']!;
	const noteFile = path.join(packageDir, 'src/order-note.tsx');
	const note = page.getByTestId('order-note');
	const afterRestart = { timeout: RESTART_TIMEOUT_MS };
	await page.goto('/shared-package/');
	await hydrate(page);
	editFile(noteFile, 'written by a shared package', 'edited in a shared package');
	await expect(note).toHaveText('Order 7, edited in a shared package.', afterRestart);
	editFile(path.join(packageDir, 'src/orders.ts'), "status: 'packed'", "status: 'on its way'");
	await expect(async () => {
		await page.getByRole('button', { name: 'Order status' }).click({ timeout: 1000 });
		await expect(page.getByTestId('order-status')).toContainText('on its way', { timeout: 300 });
	}).toPass(afterRestart);
	editFile(noteFile, '<p data', '<p onClick={() => {}} data');
	await expect(page.locator('html')).toContainText(
		/order-note\.tsx:\d+:\d+: OrderNote uses onClick on <p>/,
		afterRestart,
	);
	writeFileSync(noteFile, originals.get(noteFile)!.replace('written by', 'fixed in'));
	await expect(note).toHaveText('Order 7, fixed in a shared package.', afterRestart);
	restoreFiles();
	await expect(note).toHaveText('Order 7, written by a shared package.', afterRestart);
});

test('development answers for a function no script calls yet, and refuses another site all the same', async ({
	app,
	request,
}) => {
	edit(
		app,
		'functions/product.ts',
		'export const serverTime',
		"export const uncalled = serverFunction({ middleware: [anyone], handler: () => 'called' });\n\nexport const serverTime",
	);
	const id = createDeclaredId('src/functions/product.ts', 'uncalled');
	const call = (site: string) =>
		request.post(`/_eco/server/${id}`, { headers: { 'Sec-Fetch-Site': site }, data: {} });
	await expect.poll(async () => (await call('same-origin')).status()).toBe(200);
	expect((await call('cross-site')).status()).toBe(403);
});

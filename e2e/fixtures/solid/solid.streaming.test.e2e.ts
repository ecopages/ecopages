import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { watchCspViolations } from '../../utils/csp-violations.ts';
import { expectCounter, hydrated } from './solid-page.ts';

/** A gate name no other test or retry uses, so each request settles its boundaries when its own test says so. */
const createGate = () => `gate-${crypto.randomUUID()}`;

const releaser = (request: APIRequestContext, gate: string) => async (name: string) => {
	await request.get(`/release?gate=${gate}&name=${name}`);
};

test.describe('Streamed Solid Pages', () => {
	test('shows each fallback until its content settles, then hydrates and answers the clicks made meanwhile', async ({
		page,
		request,
	}) => {
		const reports = collectReports(page);
		const gate = createGate();
		const release = releaser(request, gate);
		await page.goto(`/report/?gate=${gate}`, { waitUntil: 'commit' });

		await expect(page.getByTestId('first-fallback')).toBeVisible();
		await expect(page.getByTestId('outer-fallback')).toBeVisible();
		await page.getByTestId('page-counter').click();
		await release('outer');
		await expect(page.getByTestId('outer')).toBeVisible();
		await expect(page.getByTestId('inner-fallback')).toBeVisible();
		await release('inner');
		await expect(page.getByTestId('outer').getByTestId('inner')).toBeVisible();
		await expect(page.getByTestId('first-fallback')).toBeVisible();
		await release('first');

		await expect(page.getByTestId('first')).toContainText('first from server </script>');
		await hydrated(page);
		await expectCounter(page, 'page-counter', 4);
		for (const name of ['layout-counter', 'first-counter', 'inner-counter']) await expectCounter(page, name, 0);
		await expect(page.getByTestId('first')).toContainText('from server');
		expect(reports).toEqual([]);
	});

	test('shows late raw HTML as a browser reads it, whatever its tags look like', async ({ page }) => {
		const response = await page.goto('/raw-html/');
		await hydrated(page);

		const sent = [...(await response!.text()).matchAll(/data-testid="raw">([\s\S]*?)<\/div><button/g)];
		expect(sent).toHaveLength(7);
		const parsed = await page.evaluate(
			(contents) =>
				contents.map((content) => {
					const document = new DOMParser().parseFromString(`<div>${content}</div>`, 'text/html');
					return document.querySelector('div')!.innerHTML;
				}),
			sent.map(([, content]) => content!),
		);
		await expect
			.poll(() => page.getByTestId('raw').evaluateAll((elements) => elements.map(({ innerHTML }) => innerHTML)))
			.toEqual(parsed);
		await page.getByTestId('raw-counter').last().click();
		await expect(page.getByTestId('raw-counter').last()).toHaveText('1');
		await expect(page.getByTestId('raw-counter')).toHaveCount(7);
	});

	test('shows the error content of a boundary that fails late', async ({ page }) => {
		const response = await page.goto('/report/?failing=1');
		await hydrated(page);

		await expect(page.getByTestId('failing-error')).toBeVisible();
		await expectCounter(page, 'first-counter', 0);
		expect(await response!.text()).not.toContain('service is down');
	});

	test('streams under a policy that allows scripts by nonce', async ({ page, request }) => {
		const readViolations = await watchCspViolations(page);
		const gate = createGate();
		await page.goto(`/nonce/?gate=${gate}`, { waitUntil: 'commit' });
		await expect(page.getByTestId('first-fallback')).toBeVisible();
		for (const name of ['first', 'outer', 'inner']) await releaser(request, gate)(name);

		await hydrated(page);
		await expectCounter(page, 'inner-counter', 0);
		expect(await readViolations()).toEqual([]);
	});

	test('answers a shell that fails with an error status', async ({ request }) => {
		expect((await request.get('/broken/')).status()).toBe(500);
	});

	test('shows Components of other Integrations in late content, and hydrates them', async ({ page, request }) => {
		const reports = collectReports(page);
		const gate = createGate();
		await page.goto(`/mixed/?gate=${gate}`, { waitUntil: 'commit' });
		await expect(page.getByTestId('mixed-fallback')).toBeVisible();
		await expect(page.getByTestId('badge-shell')).toHaveText('shellfrom Solid');
		await releaser(request, gate)('mixed');

		await expect(page.getByTestId('badge-late')).toHaveText('late');
		await hydrated(page);
		for (const name of ['react-late', 'late-counter', 'after-badge']) await expectCounter(page, name, 0);
		expect(reports).toEqual([]);
	});

	test('renders late content in the browser when its Foreign Child fails on the server', async ({
		page,
		request,
	}) => {
		const gate = createGate();
		await page.goto(`/dropped/?gate=${gate}`, { waitUntil: 'commit' });
		await expect(page.getByTestId('lost-fallback')).toBeVisible();
		for (const name of ['lost', 'nested', 'last']) await releaser(request, gate)(name);

		await hydrated(page);
		await expectCounter(page, 'last-counter', 0);
		await expect(page.getByTestId('lost')).toContainText('lost from browser');
		await expect(page.getByTestId('last')).toContainText('last from server');
	});

	test('stops quietly when the visitor leaves', async ({ app, request }) => {
		const gate = createGate();
		const before = app.getServerOutput();
		const client = new AbortController();
		const response = await fetch(`${app.url}/report/?gate=${gate}`, { signal: client.signal });
		await response.body!.getReader().read();
		client.abort();
		await new Promise((resolve) => setTimeout(resolve, 300));
		for (const name of ['first', 'outer', 'inner']) await releaser(request, gate)(name);

		expect((await request.get('/report/')).status()).toBe(200);
		expect(app.getServerOutput()).toBe(before);
	});

	for (const path of ['report', 'finished']) {
		test(`leaves the rest of ${path} working when content misses the time limit`, async ({ page, request }) => {
			const gate = createGate();
			await releaser(request, gate)('first');
			await page.goto(`/${path}/?gate=${gate}`);

			await hydrated(page);
			await expectCounter(page, 'page-counter', 3);
			await expectCounter(page, 'first-counter', 0);
			if (path === 'finished') await expect(page.getByTestId('inner')).toContainText('from browser');
			else await expect(page.getByTestId('outer-fallback')).toBeVisible();
		});
	}
});

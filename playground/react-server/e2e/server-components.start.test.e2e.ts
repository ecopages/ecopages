import { expect, test } from '../../../e2e/app-fixture.ts';
import { waitForSentRequests } from '../../../e2e/utils/sent-requests.ts';
import { connectionOf, hydrate, pathOf, watch } from './helpers';

const left = (text: string | null) => Number(text);

test('a client component in a part keeps its count across a refresh', async ({ page }) => {
	const problems = await watch(page);
	await page.goto('/control/');
	await hydrate(page);
	const stepper = page.getByTestId('stepper-in-part');
	await stepper.click();
	await stepper.click();
	await expect(stepper).toHaveText('in-part: 2');
	const before = left(await page.getByTestId('left').textContent());
	await page.getByTestId('refresh').click();
	await expect(page.getByTestId('left')).toHaveText(String(before - 1));
	await expect(stepper).toHaveText('in-part: 2');
	await stepper.click();
	await expect(stepper).toHaveText('in-part: 3');
	expect(problems).toEqual([]);
});

test('a part works after a client navigation, and its data leaves the document after hydration', async ({ page }) => {
	const problems = await watch(page);
	await page.goto('/');
	await hydrate(page);
	await page.getByRole('link', { name: 'Control and refresh' }).click();
	const stepper = page.getByTestId('stepper-in-part');
	await stepper.click();
	await expect(stepper).toHaveText('in-part: 1');
	const before = left(await page.getByTestId('left').textContent());
	await page.getByTestId('refresh').click();
	await expect(page.getByTestId('left')).toHaveText(String(before - 1));
	await expect(stepper).toHaveText('in-part: 1');
	expect(problems).toEqual([]);
	await page.goto('/control/');
	await hydrate(page);
	await expect(page.locator('script[data-eco-flight]')).toHaveCount(0);
});

test('a slow part does not hold the first bytes, and the controls on both sides of it work', async ({
	page,
	baseURL,
}) => {
	const started = performance.now();
	const response = await fetch(`${baseURL}/slow/`);
	const reader = response.body!.getReader();
	const first = new TextDecoder().decode((await reader.read()).value);
	const firstByte = performance.now() - started;
	let rest = '';
	for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
		rest += new TextDecoder().decode(chunk.value);
	expect(first).toContain('Counting the stock');
	expect(first).not.toContain('Total after');
	expect(rest).toContain('Total after');
	expect(firstByte).toBeLessThan(500);
	expect(performance.now() - started).toBeGreaterThan(1900);

	const problems = await watch(page);
	await page.goto('/slow/', { waitUntil: 'commit' });
	await expect(page.getByTestId('slow-fallback')).toBeVisible();
	await expect(page.getByTestId('slow-total')).toHaveCount(0);
	await expect(page.getByTestId('slow-total')).toContainText('Total after 2000 ms: 42');
	for (const name of ['before-slow', 'in-slow']) {
		const stepper = page.getByTestId(`stepper-${name}`);
		await expect(async () => {
			await stepper.click();
			await expect(stepper).not.toHaveText(`${name}: 0`, { timeout: 100 });
		}).toPass();
	}
	expect(problems).toEqual([]);
});

test('a function returns React with a client component that works', async ({ page }) => {
	const problems = await watch(page);
	await page.goto('/function-ui/');
	await hydrate(page);
	await page.getByRole('button', { name: 'Load a card' }).click();
	const stepper = page.getByTestId('stepper-card-1');
	await stepper.click();
	await expect(stepper).toHaveText('card-1: 1');
	await page.getByRole('button', { name: 'Load a card' }).click();
	await expect(page.getByTestId('card')).toHaveCount(2);
	await expect(page.getByTestId('card').nth(1)).toContainText('Card of Lamp');
	await expect(stepper).toHaveText('card-1: 1');
	expect(problems).toEqual([]);
});

test('children stay with the page, and a use client file works', async ({ page }) => {
	const problems = await watch(page);
	await page.goto('/slot/');
	await hydrate(page);
	await page.getByTestId('frame').getByTestId('slot-counter').click();
	await expect(page.getByTestId('slot-counter')).toHaveText('Clicked 1 times');
	await page.getByRole('link', { name: 'Library' }).click();
	for (const label of ['light', 'sound']) {
		await page.getByTestId(`toggle-${label}`).click();
		await expect(page.getByTestId(`toggle-${label}`)).toHaveText(`${label} is on`);
	}
	expect(problems).toEqual([]);
});

test('every page, part and function uses one instance of the database module', async ({ page }) => {
	const connections = new Set<string | undefined>();
	for (const path of ['/server-part/', '/control/', '/slot/', '/stock/2/']) {
		await page.goto(path);
		connections.add(await connectionOf(page));
	}
	await page.goto('/function-ui/');
	await hydrate(page);
	await page.getByRole('button', { name: 'Load a card' }).click();
	await expect(page.getByTestId('card')).toBeVisible();
	connections.add(await connectionOf(page));
	expect([...connections]).toEqual([expect.stringMatching(/^DATABASE_MODULE_MARKER \w{8}$/)]);
});

test('a refresh passes the gates of a function', async ({ app, request }) => {
	const path = pathOf(app.dir, 'LiveStock');
	const sameOrigin = { 'Sec-Fetch-Site': 'same-origin' };
	expect(
		(await request.post(path, { headers: { 'Sec-Fetch-Site': 'cross-site' }, data: { productId: '1' } })).status(),
	).toBe(403);
	expect((await request.post(path, { headers: sameOrigin, data: { productId: 1 } })).status()).toBe(400);
	const answer = await request.post(path, { headers: sameOrigin, data: { productId: '1' } });
	expect(answer.status()).toBe(200);
	expect(answer.headers()['content-type']).toContain('text/x-component');
	expect((await request.post(pathOf(app.dir, 'Frame'), { headers: sameOrigin, data: { title: 'x' } })).status()).toBe(
		404,
	);
});

test('a part with new props asks the server once and keeps the page', async ({ page }) => {
	const problems = await watch(page);
	const calls: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('/_eco/server/')) calls.push(request.postData() ?? '');
	});
	await page.goto('/new-input/');
	await hydrate(page);
	expect(calls).toEqual([]);
	await page.getByRole('button', { name: 'Product 2' }).click();
	await expect(page.getByTestId('live-stock')).toContainText('Lamp');
	await waitForSentRequests(page);
	expect(calls).toEqual(['{"productId":"2"}']);
	await expect(page.getByTestId('counter')).not.toHaveText('Clicked 0 times');
	expect(problems).toEqual([]);
});

test('a slow refresh does not take back the product chosen after it', async ({ page }) => {
	await page.goto('/new-input/');
	await hydrate(page);
	let answerRefresh = () => {};
	const held = new Promise<void>((resolve) => (answerRefresh = resolve));
	await page.route('**/_eco/server/*', async (route) => {
		if (route.request().postData() === '{"productId":"1"}') await held;
		await route.fallback();
	});
	const refreshed = page.waitForResponse((response) => response.request().postData() === '{"productId":"1"}');
	await page.getByTestId('refresh').click();
	await expect(page.getByTestId('refresh')).toHaveText('Refreshing');
	await page.getByRole('button', { name: 'Product 2' }).click();
	answerRefresh();
	await (await refreshed).finished();
	await expect(page.getByTestId('refresh')).toHaveText('Refresh');
	await expect(page.getByTestId('live-stock')).toContainText('Lamp');
	await waitForSentRequests(page);
	await expect(page.getByTestId('live-stock')).toContainText('Lamp');
});

test('a page with a policy that runs only scripts with its nonce works', async ({ page }) => {
	const problems = await watch(page);
	const response = await page.goto('/strict-policy/');
	expect(response?.headers()['content-security-policy']).toContain("'strict-dynamic'");
	await hydrate(page);
	const stepper = page.getByTestId('stepper-in-part');
	await stepper.click();
	await expect(stepper).toHaveText('in-part: 1');
	const before = left(await page.getByTestId('left').textContent());
	await page.getByTestId('refresh').click();
	await expect(page.getByTestId('left')).toHaveText(String(before - 1));
	await page.getByRole('button', { name: 'Load a card' }).click();
	await expect(page.getByTestId('card')).toHaveCount(1);
	expect(problems).toEqual([]);
});

test('trying again after a failed request for new props sends a new one', async ({ page }) => {
	await page.goto('/new-input/');
	await hydrate(page);
	let failures = 0;
	await page.route('**/_eco/server/*', async (route) => {
		if (failures === 2) return route.fallback();
		failures += 1;
		await route.fulfill({ status: 503, json: { error: `Busy ${failures}` } });
	});
	await page.getByRole('button', { name: 'Product 2' }).click();
	const problem = page.getByTestId('part-problem');
	await expect(problem).toContainText('LiveStock: Busy 1');
	await waitForSentRequests(page);
	expect(failures).toBe(1);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect.poll(() => failures).toBe(2);
	await expect(problem).toContainText('LiveStock: Busy 2');
	await waitForSentRequests(page);
	expect(failures).toBe(2);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByTestId('live-stock')).toContainText('Lamp');
	await expect(problem).toHaveCount(0);
});

test('a refresh that fails says so, keeps the part, and the next one works', async ({ page }) => {
	await page.goto('/control/');
	await hydrate(page);
	const before = left(await page.getByTestId('left').textContent());
	await page.route('**/_eco/server/*', (route) => route.fulfill({ status: 503, json: { error: 'Busy' } }), {
		times: 1,
	});
	await page.getByTestId('refresh').click();
	await expect(page.getByTestId('refresh-problem')).toContainText('Busy');
	await expect(page.getByTestId('left')).toHaveText(String(before));
	await page.getByTestId('refresh').click();
	await expect(page.getByTestId('left')).toHaveText(String(before - 1));
});

test('an error inside a part during a refresh stops at the boundary around it, and the page stays interactive', async ({
	page,
}) => {
	await page.goto('/broken-refresh/');
	await hydrate(page);
	const counter = page.getByTestId('counter');
	const clicks = await counter.textContent();
	await page.getByTestId('refresh').click();
	const fallback = page.getByRole('button', { name: 'Something went wrong. Try again' });
	await expect(fallback).toBeVisible();
	await expect(page.getByTestId('broken-lines')).toHaveCount(0);
	await counter.click();
	await expect(counter).not.toHaveText(clicks!);
	await expect(page.locator('body')).toHaveAttribute('data-eco-hydrated', 'true');
	await fallback.click();
	await expect(page.getByTestId('broken-lines')).toHaveText('Two lines');
});

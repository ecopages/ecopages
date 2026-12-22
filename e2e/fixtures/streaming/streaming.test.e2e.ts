import { expect, test, type Page } from '@playwright/test';

/** A gate name no other test or retry uses, so each request settles its boundaries when its own test says so. */
const createGate = () => `gate-${crypto.randomUUID()}`;

/** Reads a streamed response over the network, so a test sees what has arrived before the response ends. */
async function openStream(url: string) {
	const response = await fetch(url);
	const reader = response.body!.getReader();
	const decoder = new TextDecoder();
	let html = '';
	const readWhile = async (pending: () => boolean) => {
		while (pending()) {
			const { done, value } = await reader.read();
			if (done) return;
			html += decoder.decode(value, { stream: true });
		}
	};
	return {
		until: async (text: string) => {
			await readWhile(() => !html.includes(text));
			return html;
		},
		rest: async () => {
			await readWhile(() => true);
			return html;
		},
	};
}

function collectPageErrors(page: Page): string[] {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	return errors;
}

test.describe('Streamed Pages', () => {
	test('sends the fallback over the network before the content settles', async ({ request, baseURL }) => {
		const gate = createGate();
		const stream = await openStream(`${baseURL}/report/?gate=${gate}`);

		const shell = await stream.until('data-testid="last-fallback"');
		expect(shell).toContain('data-testid="first-fallback"');
		expect(shell).not.toContain('First content');
		expect(shell).not.toContain('</body>');

		for (const name of ['first', 'second', 'outer', 'inner', 'row', 'failing', 'last']) {
			await request.get(`/release?gate=${gate}&name=${name}`);
		}
		const html = await stream.rest();

		expect(html).toContain('First content');
		expect(html).toMatch(/<\/body><\/html>$/);
	});

	test('replaces each fallback in its own place, in whatever order the boundaries settle', async ({
		page,
		request,
	}) => {
		const errors = collectPageErrors(page);
		const gate = createGate();
		const release = (name: string) => request.get(`/release?gate=${gate}&name=${name}`);
		await page.goto(`/report/?gate=${gate}`, { waitUntil: 'commit' });

		await expect(page.getByTestId('first-fallback')).toBeVisible();
		await expect(page.getByTestId('second-fallback')).toBeVisible();
		await expect(page.getByTestId('first')).toHaveCount(0);

		await release('second');
		await expect(page.locator('#second')).toHaveText('Second content');
		await expect(page.getByTestId('first-fallback')).toBeVisible();

		await release('first');
		await expect(page.locator('#first')).toHaveText('First content');

		await release('inner');
		await release('outer');
		await expect(page.locator('#nested [data-testid="outer"] [data-testid="inner"]')).toHaveText('Inner content');

		await release('row');
		await expect(page.locator('[data-testid="rows"] > tr > td')).toHaveText('42');
		await expect(page.locator('[data-testid="rows"] > tr')).toHaveCount(1);

		await release('failing');
		await release('last');
		await expect(page.locator('#last')).toHaveText('Last content');
		await expect(page.getByTestId('failing-fallback')).toBeVisible();
		await expect(page.locator('[data-testid$="-fallback"]')).toHaveCount(1);
		await expect(page.locator('template[data-boundary]')).toHaveCount(0);
		expect(errors).toEqual([]);
	});

	test('reveals late content under a policy that allows scripts by nonce', async ({ page, request }) => {
		const errors = collectPageErrors(page);
		await page.addInitScript(() => {
			const violations: string[] = [];
			Object.assign(window, { violations });
			document.addEventListener('securitypolicyviolation', (event) => violations.push(event.violatedDirective));
		});
		const gate = createGate();
		const response = await page.goto(`/nonce/?gate=${gate}`, { waitUntil: 'commit' });

		expect(response!.headers()['content-security-policy']).toContain("'nonce-");
		await expect(page.getByText('Loading')).toBeVisible();
		await request.get(`/release?gate=${gate}&name=nonce`);

		await expect(page.getByTestId('nonce-content')).toBeVisible();
		await expect(page.getByText('Loading')).toHaveCount(0);
		await page.waitForLoadState('load');
		expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
		expect(errors).toEqual([]);
	});

	for (const [kind, url] of [
		['a Page', '/nonce/'],
		['a view a route handler renders', '/summary-nonce'],
	]) {
		test(`gives the inline scripts of each response of ${kind} the nonce of its own header`, async ({
			request,
		}) => {
			const read = async () => {
				const response = await request.get(url);
				const header = response.headers()['content-security-policy']!.match(/'nonce-([^']+)'/)![1];
				const inline = [...(await response.text()).matchAll(/<script(?![^>]*\ssrc=)([^>]*)>/g)];
				return { header, nonces: inline.map(([, attributes]) => attributes.match(/nonce="([^"]*)"/)?.[1]) };
			};

			const first = await read();
			const second = await read();

			expect(first.nonces.length).toBeGreaterThan(0);
			expect(new Set(first.nonces)).toEqual(new Set([first.header]));
			expect(new Set(second.nonces)).toEqual(new Set([second.header]));
			expect(second.header).not.toBe(first.header);
		});
	}

	test('sends one finished document to a request for finished HTML', async ({ request }) => {
		const response = await request.get('/report/', { headers: { 'x-ecopages-finished-html': '1' } });
		const html = await response.text();

		expect(html).toContain('<tr><td>42</td></tr>');
		expect(html).toContain('data-testid="failing-fallback"');
		expect(html).not.toContain('data-testid="first-fallback"');
		expect(html).not.toContain('<template data-boundary');
	});

	test('shows the content in place when browser-router follows a link', async ({ page }) => {
		await page.goto('/');
		await page.waitForLoadState('load');
		await page.evaluate(() => {
			const seen: string[] = [];
			Object.assign(window, { seenFallbacks: seen });
			new MutationObserver(() => {
				for (const fallback of document.querySelectorAll('[data-testid$="-fallback"]')) {
					seen.push(fallback.getAttribute('data-testid')!);
				}
			}).observe(document, { childList: true, subtree: true });
		});
		const navigation = page.waitForRequest((request) => new URL(request.url()).pathname === '/report/');

		await page.getByTestId('nav-report').click();

		expect(await (await navigation).allHeaders()).toHaveProperty('x-ecopages-finished-html', '1');
		await expect(page.locator('#last')).toHaveText('Last content');
		await expect(page.locator('#nested [data-testid="inner"]')).toHaveText('Inner content');
		await expect(page.getByTestId('failing-fallback')).toBeVisible();
		const seen = await page.evaluate(() => (window as unknown as { seenFallbacks: string[] }).seenFallbacks);
		expect([...new Set(seen)]).toEqual(['failing-fallback']);
	});

	test('streams a view a route handler renders, with the stylesheet only that view declares', async ({
		page,
		request,
	}) => {
		const html = await (await request.get('/summary')).text();
		expect(html).toContain('Loading summary');

		await page.goto('/summary');

		await expect(page.getByTestId('summary')).toHaveText('Summary content');
		await expect(page.getByRole('heading', { name: 'Summary' })).toHaveCSS('color', 'rgb(0, 128, 0)');
	});

	test('answers 404 when the Page throws NotFound before the first bytes', async ({ request }) => {
		const response = await request.get('/missing/');

		expect(response.status()).toBe(404);
		expect(await response.text()).toContain('eco-error-page__status');
	});

	test('shows the late content of a React Page inside the Layout of another Integration', async ({
		page,
		request,
	}) => {
		const errors = collectPageErrors(page);
		const gate = createGate();
		await page.goto(`/react/?gate=${gate}`, { waitUntil: 'commit' });

		await expect(page.locator('main').getByTestId('react-fallback')).toBeVisible();
		await request.get(`/release?gate=${gate}&name=react`);

		await expect(page.locator('main').getByTestId('react-content')).toBeVisible();
		await expect(page.getByTestId('react-fallback')).toHaveCount(0);
		await expect(page.getByTestId('nav-home')).toBeVisible();
		expect(errors).toEqual([]);
	});

	test('delivers a large late Page whole', async ({ page }) => {
		await page.goto('/large/');

		await expect(page.locator('li')).toHaveCount(5000);
		await expect(page.locator('li').last()).toHaveText(`4999:${'x'.repeat(1000)}`);
		await expect(page.getByTestId('after-large')).toBeVisible();
	});

	test('server-renders a Lit element and hydrates a React Island inside late content', async ({ page, request }) => {
		const errors = collectPageErrors(page);
		const lateHtml = await (await request.get('/islands/')).text();
		expect(lateHtml).toMatch(/<template data-boundary="[\w-]+"><lit-badge[^>]*><template shadowrootmode="open">/);

		await page.goto('/islands/');
		await page.getByRole('button', { name: 'Lit 0' }).click();
		await page.getByRole('button', { name: 'React 0' }).click();

		await expect(page.getByRole('button', { name: 'Lit 1' })).toHaveCount(1);
		await expect(page.getByRole('button', { name: 'React 1' })).toHaveCount(1);
		expect(errors).toEqual([]);
	});
});

test.describe('Streamed Ecopages JSX Pages', () => {
	const releaseAll = async (release: (name: string) => Promise<unknown>) => {
		for (const name of ['element', 'island', 'child']) await release(name);
	};

	test('replaces each Loading fallback, then hydrates the Radiant elements and the React Island', async ({
		page,
		request,
	}) => {
		const errors = collectPageErrors(page);
		const gate = createGate();
		const release = (name: string) => request.get(`/release?gate=${gate}&name=${name}`);
		await page.goto(`/jsx/?gate=${gate}&visitor=Ada`, { waitUntil: 'commit' });

		await expect(page.getByTestId('element-fallback')).toBeVisible();
		await expect(page.getByTestId('child-fallback')).toBeVisible();
		await expect(page.getByTestId('element')).toHaveCount(0);

		await release('element');
		const serverButton = page.getByTestId('element').getByRole('button');
		await expect(serverButton).toHaveText('Tally 0');
		const serverNode = await serverButton.elementHandle();

		await release('island');
		await release('child');
		await page.waitForLoadState('load');

		await serverButton.click();
		await expect(serverButton).toHaveText('Tally 1');
		expect(await serverNode!.evaluate((node) => node.isConnected)).toBe(true);
		await expect(page.getByTestId('element').locator('tally-box')).toContainText('Ada');

		const host = page.locator('tally-box', { has: page.getByTestId('child') });
		await expect(host.getByTestId('child')).toHaveText('Late child');
		await host.getByRole('button').click();
		await expect(host.getByRole('button')).toHaveText('Tally 1');

		await page.getByTestId('island').getByRole('button', { name: 'React 0' }).click();
		await expect(page.getByTestId('island').getByRole('button', { name: 'React 1' })).toHaveCount(1);

		await expect(page.locator('[data-testid$="-fallback"]')).toHaveCount(0);
		await expect(page.locator('template[data-for]')).toHaveCount(0);
		expect(errors).toEqual([]);
	});

	test('keeps two visitors apart when their content settles in the opposite order', async ({ request, baseURL }) => {
		const gates = [createGate(), createGate()];
		const streams = await Promise.all(
			gates.map((gate, index) => openStream(`${baseURL}/jsx/?gate=${gate}&visitor=visitor-${index}`)),
		);
		await Promise.all(streams.map((stream) => stream.until('data-testid="child-fallback"')));

		const settle = async (index: number) => {
			await releaseAll((name) => request.get(`/release?gate=${gates[index]}&name=${name}`));
			return await streams[index]!.rest();
		};
		const second = await settle(1);
		const first = await settle(0);

		expect(first).toContain('visitor-0');
		expect(first).not.toContain('visitor-1');
		expect(second).toContain('visitor-1');
		expect(second).not.toContain('visitor-0');
		for (const html of [first, second]) {
			expect(html).toMatch(
				/<template data-for="eco-\d+b0"><div data-testid="element"><tally-box[^>]*data-radiant-ssr/,
			);
		}
	});
});

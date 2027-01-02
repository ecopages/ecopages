import { createServer, request as httpRequest } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { expect, type Locator, type Page, type Request, type Route } from '@playwright/test';
import { fetchRoute, pageRequest } from '../../base-test.ts';
import { test } from '../../app-fixture.ts';
import { waitForSentRequests } from '../../utils/sent-requests.ts';

type ToolResult = { isError?: boolean; content: Array<{ text: string }>; structuredContent: Record<string, unknown> };

/**
 * A stand-in for the browser's WebMCP `document.modelContext`, injected before any page script runs. It behaves
 * like the spec: `registerTool` rejects a duplicate name, and a tool leaves the list only when the signal it was
 * registered with aborts.
 */
function installFakeModelContext(): void {
	type Tool = {
		name: string;
		description: string;
		inputSchema?: unknown;
		execute(input: unknown, options: { signal: AbortSignal }): Promise<unknown>;
	};
	const tools = new Map<string, Tool>();
	const modelContext = {
		registerTool(tool: Tool, options: { signal: AbortSignal }) {
			if (tools.has(tool.name)) {
				return Promise.reject(
					new DOMException(`A tool named "${tool.name}" is already registered.`, 'InvalidStateError'),
				);
			}
			tools.set(tool.name, tool);
			options.signal.addEventListener('abort', () => {
				if (tools.get(tool.name) === tool) tools.delete(tool.name);
			});
			return Promise.resolve(undefined);
		},
	};
	Object.defineProperty(document, 'modelContext', { value: modelContext, configurable: true });
	Object.assign(window, {
		__agent: {
			names: () => [...tools.keys()].sort(),
			definitions: () =>
				[...tools.values()].map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
			execute: (name: string, input: unknown) => {
				const tool = tools.get(name);
				if (!tool) throw new Error(`No tool ${name}`);
				return tool.execute(input, { signal: new AbortController().signal });
			},
		},
	});
}

const toolNames = (page: Page) =>
	page.evaluate(() => (window as unknown as { __agent: { names(): string[] } }).__agent.names());

const execute = (page: Page, name: string, input: unknown) =>
	page.evaluate(
		([toolName, toolInput]) =>
			(
				window as unknown as { __agent: { execute(name: string, input: unknown): Promise<unknown> } }
			).__agent.execute(toolName as string, toolInput),
		[name, input] as const,
	) as Promise<ToolResult>;

const fieldShirtS = 'gid://ecoshop/ProductVariant/field-shirt-s';
const fieldShirtM = 'gid://ecoshop/ProductVariant/field-shirt-m';
const fieldShirtL = 'gid://ecoshop/ProductVariant/field-shirt-l';

test.describe('ecoshop WebMCP tools', () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(installFakeModelContext);
	});

	test('a product page registers the Shopify storefront tools and its own add_to_cart', async ({ page }) => {
		await page.goto('/products/field-shirt');

		await expect
			.poll(() => toolNames(page))
			.toEqual([
				'add_to_cart',
				'ask_business',
				'browse_store',
				'cancel_cart',
				'create_cart',
				'get_cart',
				'get_product',
				'proceed_to_checkout',
				'search_catalog',
				'show_variant',
				'update_cart',
			]);
	});

	test("an agent adds to the visitor's cart and the header count shows it before the tool returns", async ({
		page,
	}) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');
		await page.evaluate(() => Object.assign(window, { __samePage: true }));

		const { result, headerCount } = await page.evaluate(async (variant) => {
			const agent = (
				window as unknown as { __agent: { execute(name: string, input: unknown): Promise<unknown> } }
			).__agent;
			const outcome = (await agent.execute('add_to_cart', { item: { id: variant }, quantity: 2 })) as ToolResult;
			return {
				result: outcome,
				headerCount: document.querySelector('cart-count [data-ref="value"]')?.textContent,
			};
		}, fieldShirtM);

		expect(result.isError).toBeFalsy();
		expect(result.structuredContent).toMatchObject({ item_count: 2 });
		expect(headerCount).toBe('2');
		expect(await page.evaluate(() => (window as unknown as { __samePage?: boolean }).__samePage)).toBe(true);

		const cart = await execute(page, 'get_cart', {});
		expect(cart.structuredContent).toMatchObject({
			line_items: [expect.objectContaining({ quantity: 2, item: expect.objectContaining({ id: fieldShirtM }) })],
		});
	});

	/**
	 * @remarks
	 * The first visit loads the product page in full: the dev server reloads open pages when a page first imports a
	 * package it has not bundled yet, which would otherwise break the client navigation under test.
	 */
	test('after an agent adds to the cart, the cart page a client navigation opens shows the line', async ({
		page,
	}) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');
		await page.goto('/cart');
		await expect(page.locator('.cart-line')).toHaveCount(0);
		await page.evaluate(() => Object.assign(window, { __samePage: true }));
		await page.locator('a[href="/"]').first().click();
		await page.locator('.product-card__link[href="/products/field-shirt/"]').click();
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');

		await execute(page, 'add_to_cart', { item: { id: fieldShirtM }, quantity: 2 });
		await expect(page.getByText('Your assistant added this to your cart', { exact: true })).toBeVisible();

		await page.locator('.cart-link').click();
		await expect(page).toHaveURL(/\/cart\/?$/u);
		await expect(page.locator('.cart-line')).toHaveCount(1);
		await expect(page.locator('.cart-line [data-number-field-input]')).toHaveValue('2');
		expect(await page.evaluate(() => (window as unknown as { __samePage?: boolean }).__samePage)).toBe(true);
	});

	test('a tool that opens a page goes through the router and keeps the tools registered', async ({ page }) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');
		await page.evaluate(() => Object.assign(window, { __samePage: true }));

		const result = await execute(page, 'browse_store', { collection: 'apparel', navigate: true });

		expect(result.isError).toBeFalsy();
		await expect(page).toHaveURL(/\/collections\/apparel\/?$/u);
		await expect.poll(() => toolNames(page)).not.toContain('add_to_cart');
		expect(await toolNames(page)).toContain('search_catalog');
		expect(await page.evaluate(() => (window as unknown as { __samePage?: boolean }).__samePage)).toBe(true);
	});

	test('an agent that empties the cart while the cart page is open refreshes it in place', async ({ page }) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');
		await execute(page, 'add_to_cart', { item: { id: fieldShirtM }, quantity: 1 });
		await page.locator('.cart-link').click();
		await expect(page.locator('.cart-line')).toHaveCount(1);
		await page.evaluate(() => Object.assign(window, { __samePage: true }));
		const cart = await execute(page, 'get_cart', {});

		await execute(page, 'cancel_cart', { id: cart.structuredContent.id });

		await expect(page.locator('.cart-line')).toHaveCount(0);
		expect(await page.evaluate(() => (window as unknown as { __samePage?: boolean }).__samePage)).toBe(true);
	});

	test('page tools follow a client navigation from a product page to the cart', async ({ page }) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');
		await page.evaluate(() => Object.assign(window, { __samePage: true }));

		await page.locator('.cart-link').click();
		await expect(page).toHaveURL(/\/cart\/?$/u);

		await expect.poll(() => toolNames(page)).not.toContain('add_to_cart');
		expect(await toolNames(page)).toEqual(expect.arrayContaining(['get_cart', 'update_cart', 'cancel_cart']));
		expect(await page.evaluate(() => (window as unknown as { __samePage?: boolean }).__samePage)).toBe(true);
	});

	test('invalid input is refused by the server, naming the field, and the cart stays empty', async ({ page }) => {
		const calls: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/agent-tools')) calls.push(request.url());
		});
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');

		const result = await execute(page, 'add_to_cart', { item: { id: fieldShirtM }, quantity: 0 });

		expect(result.isError).toBe(true);
		expect(result.content[0]?.text).toMatch(/Invalid input\. quantity: /u);
		expect(calls).toHaveLength(1);
		await expect(page.locator('cart-form .add-to-cart__status')).toContainText('quantity: ');
		const cart = await execute(page, 'get_cart', {});
		expect(cart.structuredContent).toMatchObject({ item_count: 0 });
		await expect(page.locator('cart-count')).toBeHidden();
	});

	test('the catalog tools return results within the size Chrome recommends, so Radiant warns of nothing', async ({
		page,
	}) => {
		const warnings: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'warning' || message.type() === 'error') warnings.push(message.text());
		});
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');

		const results = [
			await execute(page, 'search_catalog', { catalog: { query: 'shirt' } }),
			await execute(page, 'get_product', {}),
			await execute(page, 'browse_store', { collection: 'all' }),
			await execute(page, 'ask_business', { ask: { query: 'What is your return policy?' } }),
		];

		for (const result of results) expect(JSON.stringify(result).length).toBeLessThanOrEqual(1500);
		expect(warnings).toEqual([]);
	});

	test('a shopper who adds more than the store holds is told how many went in, in the toast', async ({ page }) => {
		await page.goto('/products/canvas-tote');
		await page.locator('cart-form [data-number-field-input]').fill('5');

		await page.getByRole('button', { name: 'Add to cart' }).click();

		await expect(
			page.getByLabel('Notifications').getByText('only 3 in stock, so the cart holds 3 instead of 5.'),
		).toBeVisible();
		await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('3');
	});

	test('the quantity stepper raises the quantity the button adds', async ({ page }) => {
		await page.goto('/products/steel-bottle');
		await page.waitForFunction(() => customElements.get('rui-number-field') && customElements.get('cart-form'));
		await page.locator('cart-form').getByRole('button', { name: 'Increment' }).click();

		await page.getByRole('button', { name: 'Add to cart' }).click();

		await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('2');
	});

	test('an agent that asks for more than the store holds gets the line at the stock and a warning', async ({
		page,
	}) => {
		await page.goto('/products/canvas-tote');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');

		const result = await execute(page, 'add_to_cart', {
			item: { id: 'gid://ecoshop/ProductVariant/canvas-tote' },
			quantity: 5,
		});

		expect(result.structuredContent).toMatchObject({
			item_count: 3,
			messages: [
				{ type: 'warning', code: 'quantity_reduced', content: expect.stringContaining('only 3 in stock') },
			],
		});
		await expect(
			page.getByLabel('Notifications').getByText('only 3 in stock, so the cart holds 3 instead of 5.'),
		).toBeVisible();
	});

	test('the server checks the input of a call that skips the browser', async ({ page }) => {
		await page.goto('/products/field-shirt');

		const response = await pageRequest(page).post('/api/agent-tools/add_to_cart?product=field-shirt', {
			data: { item: { id: fieldShirtM }, quantity: 0 },
			headers: { Origin: new URL(page.url()).origin },
		});

		const { result } = (await response.json()) as { result: ToolResult };
		expect(result.isError).toBe(true);
		expect(result.content[0]?.text).toMatch(/quantity/u);
	});

	test('the add button and the agent run the same add: the same header count, each toast says who added', async ({
		page,
	}) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');

		await page.getByRole('button', { name: 'Add to cart' }).click();
		await expect(page.getByText('Added to your cart', { exact: true })).toBeVisible();
		await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('1');
		await expect(page.getByRole('button', { name: 'Add to cart' })).toBeEnabled();

		await execute(page, 'add_to_cart', { item: { id: fieldShirtM }, quantity: 2 });

		await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('3');
		await expect(page.getByText('Your assistant added this to your cart', { exact: true })).toBeVisible();
	});

	test('the variant the shopper picked is the one the button adds', async ({ page }) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');

		await page.getByText('L', { exact: true }).click();
		await page.getByRole('button', { name: 'Add to cart' }).click();
		await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('1');

		const cart = await execute(page, 'get_cart', {});
		expect(cart.structuredContent).toMatchObject({
			line_items: [expect.objectContaining({ item: expect.objectContaining({ id: fieldShirtL }) })],
		});
	});

	test('a second addition while one is on its way is refused, and only the first is added', async ({ page }) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');

		const results = await page.evaluate(async (variant) => {
			const agent = (
				window as unknown as { __agent: { execute(name: string, input: unknown): Promise<unknown> } }
			).__agent;
			return Promise.all([
				agent.execute('add_to_cart', { item: { id: variant }, quantity: 1 }),
				agent.execute('add_to_cart', { item: { id: variant }, quantity: 1 }),
			]) as Promise<ToolResult[]>;
		}, fieldShirtM);

		expect(results.filter((result) => result.isError)).toHaveLength(1);
		expect(results.find((result) => result.isError)?.content[0]?.text).toMatch(/still on its way/u);
		await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('1');
	});

	test('an add the store refuses shows in the form and comes back as a tool error', async ({ page }) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');

		const result = await execute(page, 'add_to_cart', {
			item: { id: 'gid://ecoshop/ProductVariant/canvas-tote' },
			quantity: 1,
		});

		expect(result.isError).toBe(true);
		await expect(page.locator('cart-form [data-ref="status"]')).toContainText(
			'not a variant of the product on this page',
		);
		await expect(page.locator('cart-count')).toBeHidden();
	});

	test('show_variant selects the variant in the picker on the same page before it returns', async ({ page }) => {
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('show_variant');
		await page.evaluate(() => Object.assign(window, { __samePage: true }));

		const { result, checked } = await page.evaluate(async () => {
			const agent = (
				window as unknown as { __agent: { execute(name: string, input: unknown): Promise<unknown> } }
			).__agent;
			const outcome = (await agent.execute('show_variant', {
				catalog: { selected_options: [{ name: 'Size', value: 'L' }] },
			})) as ToolResult;
			const radio = document.querySelector<HTMLInputElement>('cart-form input[type="radio"]:checked');
			return { result: outcome, checked: radio?.value };
		});

		expect(result.isError).toBeFalsy();
		expect(checked).toBe('gid://ecoshop/ProductVariant/field-shirt-l');
		expect(new URL(page.url()).pathname).toMatch(/^\/products\/field-shirt\/?$/u);
		expect(await page.evaluate(() => (window as unknown as { __samePage?: boolean }).__samePage)).toBe(true);
	});

	test('the page tools carry the names, descriptions and schemas /mcp lists, bundled and never fetched', async ({
		page,
	}) => {
		const downloads: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/agent-tools') && request.method() === 'GET') downloads.push(request.url());
		});
		await page.goto('/products/field-shirt');
		await expect.poll(() => toolNames(page)).toContain('add_to_cart');
		const registered = await page.evaluate(() =>
			(
				window as unknown as {
					__agent: { definitions(): Array<{ name: string; description: string; inputSchema: unknown }> };
				}
			).__agent.definitions(),
		);

		const response = await pageRequest(page).post('/mcp', {
			headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
			data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
		});
		const { result } = (await response.json()) as {
			result: { tools: Array<{ name: string; description: string; inputSchema: { properties: object } }> };
		};

		expect(downloads).toEqual([]);
		for (const tool of result.tools) {
			const onPage = registered.find((entry) => entry.name === tool.name);
			expect(onPage, tool.name).toBeDefined();
			expect(onPage?.description).toBe(tool.description);
			const schema = onPage?.inputSchema as { properties: object } | undefined;
			expect(Object.keys(schema?.properties ?? {})).toEqual(Object.keys(tool.inputSchema.properties));
		}
	});
});

/** The first line of the answer to a raw request with the given `Host`, sent to the running server's port. */
function firstLineFor(appUrl: string, host: string, upgrade: boolean, origin?: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const socket = connect({ host: 'localhost', port: Number(new URL(appUrl).port) }, () => {
			const upgradeHeaders = upgrade
				? `${origin ? `Origin: ${origin}\r\n` : ''}Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n`
				: 'Connection: close\r\n';
			socket.write(`GET /${upgrade ? '_hmr' : ''} HTTP/1.1\r\nHost: ${host}\r\n${upgradeHeaders}\r\n`);
		});
		let answer = '';
		socket.on('data', (chunk) => {
			answer += chunk.toString();
			if (answer.includes('\r\n')) {
				resolve(answer.split('\r\n')[0] ?? '');
				socket.destroy();
			}
		});
		socket.on('error', reject);
	});
}

test('the dev server refuses a request and the HMR socket for a host it does not serve, and allows loopback names', async ({
	app,
}) => {
	const { port } = new URL(app.url);

	expect(await firstLineFor(app.url, `evil.example:${port}`, false)).toMatch(/ 400 /u);
	expect(await firstLineFor(app.url, `evil.example:${port}`, true)).toMatch(/ 400 /u);
	expect(await firstLineFor(app.url, `localhost:${port}`, false)).toMatch(/ 200 /u);
	expect(await firstLineFor(app.url, `127.0.0.1:${port}`, false)).toMatch(/ 200 /u);
	expect(await firstLineFor(app.url, `localhost:${port}`, true)).toMatch(/ 101 /u);
	expect(await firstLineFor(app.url, `localhost:${port}`, true, app.url)).toMatch(/ 101 /u);
	expect(await firstLineFor(app.url, `localhost:${port}`, true, 'http://evil.example')).toMatch(/ 403 /u);
	expect(await firstLineFor(app.url, `localhost:${port}`, true, 'null')).toMatch(/ 403 /u);
});

test('a page of another site cannot open the HMR socket of the dev server', async ({ app, page }) => {
	await page.route('http://evil.test/**', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<html></html>' }),
	);
	await page.goto('http://evil.test/');
	const { port } = new URL(app.url);

	const outcome = await page.evaluate(
		(url) =>
			new Promise<string>((resolve) => {
				const socket = new WebSocket(url);
				socket.onopen = () => resolve('open');
				socket.onerror = () => resolve('refused');
			}),
		`ws://localhost:${port}/_hmr`,
	);
	const own = await page.goto('/').then(() =>
		page.evaluate(
			(url) =>
				new Promise<string>((resolve) => {
					const socket = new WebSocket(url);
					socket.onopen = () => resolve('open');
					socket.onerror = () => resolve('refused');
				}),
			`ws://localhost:${port}/_hmr`,
		),
	);

	expect(outcome).toBe('refused');
	expect(own).toBe('open');
});

test('without WebMCP, no tool is registered and nothing is logged', async ({ page }) => {
	const messages: string[] = [];
	const toolRequests: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') messages.push(message.text());
	});
	page.on('pageerror', (error) => messages.push(String(error)));
	page.on('request', (request) => {
		if (request.url().includes('/api/agent-tools')) toolRequests.push(request.url());
	});

	await page.goto('/products/field-shirt');
	await page.waitForFunction(() =>
		Boolean(
			customElements.get('store-agent-tools') &&
			customElements.get('cart-form') &&
			customElements.get('cart-count'),
		),
	);

	expect(await page.evaluate(() => 'modelContext' in document)).toBe(false);
	expect(toolRequests).toEqual([]);
	expect(messages).toEqual([]);
});

test('a polyfill that installs document.modelContext after the page loaded gets the tools', async ({ page }) => {
	const messages: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') messages.push(message.text());
	});
	await page.goto('/products/field-shirt');
	await page.waitForFunction(() =>
		Boolean(
			customElements.get('store-agent-tools') &&
			customElements.get('cart-form') &&
			customElements.get('cart-count'),
		),
	);
	expect(await page.evaluate(() => 'modelContext' in document)).toBe(false);

	await page.evaluate(installFakeModelContext);
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));

	await expect
		.poll(() => toolNames(page))
		.toEqual(expect.arrayContaining(['add_to_cart', 'show_variant', 'get_cart', 'search_catalog', 'create_cart']));
	expect(messages).toEqual([]);
	const result = await execute(page, 'add_to_cart', { item: { id: fieldShirtM }, quantity: 1 });
	expect(result.isError).toBeFalsy();
	await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('1');
});

test('the header search form is a plain GET form that the router submits as a client navigation', async ({ page }) => {
	await page.goto('/');
	await page.evaluate(() => {
		(window as Window & { __loadMarker?: boolean }).__loadMarker = true;
	});

	await page.locator('.store-header__search input[name="q"]').fill('shirt');
	await page.locator('.store-header__search input[name="q"]').press('Enter');

	await expect(page).toHaveURL(/\/search\/?\?q=shirt$/u);
	expect(await page.evaluate(() => (window as Window & { __loadMarker?: boolean }).__loadMarker)).toBe(true);
});

test('the cart works without JavaScript', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	const page = await context.newPage();

	await page.goto('/products/steel-bottle');
	await page.getByText('750 ml').click();
	await page.getByRole('button', { name: 'Add to cart' }).click();

	await expect(page).toHaveURL(/\/cart\/?$/u);
	await expect(page.locator('.cart-line')).toHaveCount(1);
	await expect(page.locator('.cart-line__variant')).toHaveText('750 ml');
	await context.close();
});

test('a form without JavaScript posts the variant and the quantity the shopper chose', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	const page = await context.newPage();

	await page.goto('/products/field-shirt');
	await expect(page.locator('cart-form input[type="hidden"][name="variantId"]')).toHaveCount(0);
	await expect(page.locator('cart-form input[type="radio"]:checked')).toHaveAttribute('value', fieldShirtS);
	await expect(page.locator('cart-form rui-number-field input[name="quantity"]')).toHaveValue('1');
	await page.getByText('L', { exact: true }).click();
	await page.locator('cart-form rui-number-field input[name="quantity"]').fill('3');
	await page.getByRole('button', { name: 'Add to cart' }).click();

	await expect(page).toHaveURL(/\/cart\/?$/u);
	await expect(page.locator('.cart-line__variant')).toHaveText('L');
	await expect(page.locator('.cart-line [data-number-field-input]')).toHaveValue('3');
	await context.close();
});

test('a cart line changes its quantity through a form without JavaScript', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	const page = await context.newPage();

	await page.goto('/products/steel-bottle');
	await page.getByRole('button', { name: 'Add to cart' }).click();
	await expect(page).toHaveURL(/\/cart\/?$/u);
	await page.locator('.cart-line [data-number-field-input]').fill('4');
	await page.getByRole('button', { name: 'Update' }).click();

	await expect(page).toHaveURL(/\/cart\/?$/u);
	await expect(page.locator('.cart-line [data-number-field-input]')).toHaveValue('4');
	await context.close();
});

test('a product with one variant posts it without a picker', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	const page = await context.newPage();

	await page.goto('/products/canvas-tote');
	await expect(page.locator('cart-form input[type="radio"]')).toHaveCount(0);
	await page.getByRole('button', { name: 'Add to cart' }).click();

	await expect(page).toHaveURL(/\/cart\/?$/u);
	await expect(page.locator('.cart-line')).toHaveCount(1);
	await context.close();
});

test('the cart page says a line is short of what a form without JavaScript asked for', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	const page = await context.newPage();

	await page.goto('/products/canvas-tote');
	await page.locator('cart-form input[name="quantity"]').fill('5');
	await page.getByRole('button', { name: 'Add to cart' }).click();

	await expect(page).toHaveURL(/\/cart\/?\?notice=short/u);
	await expect(page.getByText('Canvas Tote: only 3 in stock, so the cart holds 3 instead of 5.')).toBeVisible();
	await expect(page.locator('.cart-line [data-number-field-input]')).toHaveValue('3');

	const [shirt, tote] = ['field-shirt-m', 'canvas-tote'].map((name) => `gid://ecoshop/ProductVariant/${name}`);
	await pageRequest(page).post('/api/cart', {
		form: { intent: 'add', variantId: shirt },
		headers: { 'Sec-Fetch-Site': 'same-origin' },
	});
	await page.goto(`/cart/?notice=short&line=${shirt}&wanted=4&held=1&line=${tote}&wanted=6&held=3`);
	for (const sentence of [/Field Shirt \(M\): only 1 in stock/u, /holds 3 instead of 6/u]) {
		await expect(page.getByText(sentence)).toBeVisible();
	}
	await context.close();
});

test('the cart page says a form without JavaScript posted something it cannot add', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	const page = await context.newPage();

	await page.goto('/products/canvas-tote');
	await page.locator('cart-form input[name="quantity"]').evaluate((input: HTMLInputElement) => {
		input.removeAttribute('max');
		input.value = '500';
	});
	await page.getByRole('button', { name: 'Add to cart' }).click();

	await expect(page).toHaveURL(/\/cart\/?\?notice=invalid/u);
	await expect(page.getByText('That cart change was not valid.')).toBeVisible();
	await context.close();
});

test('a cart line saves its quantity as the stepper changes it, with no Update button', async ({ page }) => {
	await page.goto('/products/steel-bottle');
	await page.waitForFunction(() => customElements.get('cart-form'));
	await page.getByRole('button', { name: 'Add to cart' }).click();
	await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('1');

	await page.goto('/cart');
	await page.waitForFunction(() => customElements.get('cart-editor') && customElements.get('rui-number-field'));
	const line = page.locator('.cart-line').first();
	await expect(line.getByRole('button', { name: 'Update' })).toBeHidden();
	await line.getByRole('button', { name: 'Increment' }).click();
	await line.getByRole('button', { name: 'Increment' }).click();

	await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('3');
	await expect(page.locator('.cart-line [data-number-field-input]')).toHaveValue('3');

	for (let step = 0; step < 3; step += 1) await line.getByRole('button', { name: 'Decrement' }).click();
	await expect(page.getByText('Your cart is empty.')).toBeVisible();
});

async function openCartWithTote(page: Page) {
	await page.goto('/products/canvas-tote');
	await page.waitForFunction(() => customElements.get('cart-form'));
	await page.getByRole('button', { name: 'Add to cart' }).click();
	await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('1');
	await page.goto('/cart');
	await page.waitForFunction(() => customElements.get('cart-editor') && customElements.get('rui-number-field'));
	return page.locator('.cart-line [data-number-field-input]');
}

test('the cart says so when it lowers a quantity to what is in stock', async ({ page }) => {
	const quantity = await openCartWithTote(page);
	await quantity.fill('10');
	await quantity.press('Tab');

	await expect(page.getByText('only 3 in stock')).toBeVisible();
	await expect(quantity).toHaveValue('3');
});

test('checking out right after a change keeps the new quantity', async ({ page }) => {
	const quantity = await openCartWithTote(page);
	await quantity.fill('2');
	await page.getByRole('link', { name: 'Check out' }).click();

	await expect(page).toHaveURL(/\/demo-checkout\/?$/u);
	await page.goto('/cart');
	await expect(quantity).toHaveValue('2');
});

/** As long as `cart-editor` lets a quantity rest before it saves it. */
const SAVE_REST_MS = 400;

const isSave = (request: Request) => request.method() === 'POST' && request.url().endsWith('/api/cart');

/** Opens the cart with wraps, a tote and a shirt, and returns the line of each. */
async function openCartWithThreeLines(page: Page) {
	for (const variant of ['beeswax-wraps', 'canvas-tote', 'field-shirt-m']) {
		await pageRequest(page).post('/api/cart', {
			form: { intent: 'add', variantId: `gid://ecoshop/ProductVariant/${variant}` },
			headers: { 'Sec-Fetch-Site': 'same-origin' },
		});
	}
	await page.goto('/cart');
	await page.waitForFunction(() => customElements.get('cart-editor') && customElements.get('rui-number-field'));
	const line = (handle: string) => page.locator('.cart-line', { has: page.locator(`a[href*="${handle}"]`) });
	return { wraps: line('beeswax-wraps'), tote: line('canvas-tote'), shirt: line('field-shirt') };
}

/**
 * Adds `latency` milliseconds to every request.
 *
 * @remarks
 * It slows the network, not a route: a `keepalive` post that is intercepted and then redirected never gets its answer.
 */
async function slowDownNetwork(page: Page, latency: number) {
	const session = await page.context().newCDPSession(page);
	await session.send('Network.enable');
	await session.send('Network.emulateNetworkConditions', {
		offline: false,
		latency,
		downloadThroughput: -1,
		uploadThroughput: -1,
	});
}

const increment = (line: Locator) => line.getByRole('button', { name: 'Increment' }).click();
const quantityOf = (line: Locator) => line.locator('[data-number-field-input]');

test('quick changes on two lines and a removal in between all reach a slow store', async ({ page }) => {
	const { wraps, tote, shirt } = await openCartWithThreeLines(page);
	await slowDownNetwork(page, 500);

	await increment(wraps);
	await tote.getByRole('button', { name: /^Remove/u }).click();
	await increment(shirt);

	await expect(tote).toHaveCount(0);
	for (const line of [wraps, shirt]) await expect(quantityOf(line)).toHaveValue('2');
	await page.reload();
	await expect(tote).toHaveCount(0);
	for (const line of [wraps, shirt]) await expect(quantityOf(line)).toHaveValue('2');
	await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('4');
});

test('leaving the cart sends the lines not saved yet in one request, which replaces the one on its way and which a change made on return waits for', async ({
	page,
}) => {
	const { wraps, tote, shirt } = await openCartWithThreeLines(page);
	const held: Route[] = [];
	await page.route('**/api/cart', (route) => void held.push(route));
	await increment(wraps);
	await expect.poll(() => held.length).toBe(1);
	await increment(shirt);
	await increment(tote);
	await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));

	await expect.poll(() => held.length).toBe(2);
	const { lines } = held[1].request().postDataJSON() as { lines: Array<{ quantity: number }> };
	expect(lines.map(({ quantity }) => quantity)).toEqual([2, 2, 2]);
	await expect.poll(() => held[0].request().failure()).not.toBeNull();

	await increment(shirt);
	await expect(page.locator('cart-editor')).toHaveAttribute('aria-busy', 'true');
	await waitForSentRequests(page);
	expect(held).toHaveLength(2);
	await held[1].fulfill({ response: await fetchRoute(held[1]) });
	await expect.poll(() => held.length).toBe(3);
	expect(held[2].request().postDataJSON()).toMatchObject({ lines: [{ quantity: 3 }] });
});

test('a change made after leaving twice during one slow answer is sent once both answers are in', async ({ page }) => {
	const { wraps, tote, shirt } = await openCartWithThreeLines(page);
	const held: Route[] = [];
	await page.route('**/api/cart', (route) => void held.push(route));
	const leave = () => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
	const answer = async (route: Route) => route.fulfill({ response: await fetchRoute(route) });
	await increment(wraps);
	await leave();
	await expect.poll(() => held.length).toBe(1);
	await increment(shirt);
	await expect(page.locator('cart-editor')).toHaveAttribute('aria-busy', 'true');
	await leave();
	await expect.poll(() => held.length).toBe(2);
	await page.clock.install();
	await increment(tote);
	await page.clock.runFor(SAVE_REST_MS);

	const firstRead = page.waitForEvent('requestfinished', (request) => request === held[0].request());
	await answer(held[0]);
	await firstRead;
	await waitForSentRequests(page);
	expect(held).toHaveLength(2);
	await answer(held[1]);

	await expect.poll(() => held.length).toBe(3);
	expect(held[2].request().postDataJSON()).toMatchObject({ lines: [{ quantity: 2 }] });
});

/**
 * The save fails as browsers fail it: a page load cancels every request on its way before `pagehide`, in Firefox and
 * WebKit as soon as the load starts. Safari on iOS says nothing before it, since it has no `beforeunload`.
 */
test('a save the browser cancels as the next page starts to load is sent again on leaving, with no failure said', async ({
	page,
}) => {
	const { wraps } = await openCartWithThreeLines(page);
	const held: Route[] = [];
	await page.route('**/api/cart', (route) => void (isSave(route.request()) ? held.push(route) : route.continue()));
	await increment(wraps);
	await expect.poll(() => held.length).toBe(1);
	await page.getByRole('link', { name: 'Shipping, returns and other policies' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Store policies' })).toBeVisible();

	const failed = page.waitForEvent('requestfailed', isSave);
	await held[0].abort();
	await failed;
	await waitForSentRequests(page);
	await expect.soft(page.getByText('Your quantities were not saved.')).toHaveCount(0);
	await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));

	await expect.poll(() => held.length).toBe(2);
	expect(held[1].request().postDataJSON()).toMatchObject({ lines: [{ quantity: 2 }] });
});

/**
 * Serves `origin` on a port of its own, and keeps the answer to the first cart save until `release()`.
 *
 * @remarks
 * An intercepted route cannot show a request the browser goes on with after an abort, as the store never gets it.
 */
async function holdFirstSaveAnswer(origin: string) {
	const firstAnswered = Promise.withResolvers<void>();
	const firstClosed = Promise.withResolvers<void>();
	const released = Promise.withResolvers<void>();
	let saves = 0;
	const server = createServer((incoming, outgoing) => {
		const save = incoming.method === 'POST' && incoming.url === '/api/cart' ? saves++ : undefined;
		if (save === 0) outgoing.on('close', firstClosed.resolve);
		const headers = { ...incoming.headers, host: new URL(origin).host };
		const forwarded = httpRequest(
			new URL(incoming.url!, origin),
			{ method: incoming.method, headers },
			(answer) => {
				if (save === 0) firstAnswered.resolve();
				void (save === 0 ? released.promise : Promise.resolve()).then(() => {
					outgoing.writeHead(answer.statusCode!, answer.headers);
					answer.pipe(outgoing);
				});
			},
		);
		forwarded.on('error', () => outgoing.destroy());
		incoming.pipe(forwarded);
	});
	await new Promise<void>((resolve) => server.listen(0, () => resolve()));
	return {
		url: `http://localhost:${(server.address() as AddressInfo).port}`,
		firstAnswered: firstAnswered.promise,
		/** Settles when the answer to the first save went out, or the browser had cancelled that save. */
		firstClosed: firstClosed.promise,
		release: released.resolve,
		close: () => {
			server.closeAllConnections();
			server.close();
		},
	};
}

/** Whether the store answered the save the page sent on leaving. */
async function hasLeavingCart(page: Page): Promise<boolean> {
	return (await page.context().cookies()).some(({ name }) => name === 'ecoshop_cart_leaving');
}

test('a save replaced on leaving the cart does not bring its older quantities back', async ({ page, app }) => {
	const { wraps, tote, shirt } = await openCartWithThreeLines(page);
	const store = await holdFirstSaveAnswer(app.url);
	try {
		await page.goto(`${store.url}/cart/`);
		await page.waitForFunction(() => customElements.get('cart-editor') && customElements.get('rui-number-field'));
		await increment(wraps);
		await store.firstAnswered;
		await increment(shirt);
		await increment(tote);
		await page.evaluate(() => void window.dispatchEvent(new PageTransitionEvent('pagehide')));
		await expect.poll(() => hasLeavingCart(page)).toBe(true);
		store.release();
		await store.firstClosed;

		await page.goto('/cart/');
		for (const line of [wraps, shirt, tote]) await expect(quantityOf(line)).toHaveValue('2');
	} finally {
		store.close();
	}
});

test('a change made after leaving the cart and returning during a save waits for that save', async ({ page }) => {
	const { wraps, shirt } = await openCartWithThreeLines(page);
	const saves: Request[] = [];
	const refreshes: Request[] = [];
	page.on('request', (request) => {
		if (isSave(request)) saves.push(request);
		if (new URL(request.url()).pathname === '/cart/') refreshes.push(request);
	});
	await slowDownNetwork(page, 1_500);
	await increment(wraps);
	await expect.poll(() => saves.length).toBe(1);

	await page.evaluate(() => {
		const editor = document.querySelector('cart-editor')!;
		editor.replaceWith(editor.cloneNode(true));
	});
	await page.clock.install();
	await increment(shirt);
	await page.clock.runFor(SAVE_REST_MS);
	await expect(page.locator('cart-editor')).toHaveAttribute('aria-busy', 'true');
	await waitForSentRequests(page);
	expect(saves).toHaveLength(1);

	await expect(async () => {
		expect(saves).toHaveLength(2);
		expect(await saves[1].response()).not.toBeNull();
	}).toPass();
	expect(await (await pageRequest(page).get('/api/cart')).json()).toMatchObject({ totalQuantity: 5 });
	await expect.poll(() => refreshes.length).toBeGreaterThan(0);
	await waitForSentRequests(page);
	expect(refreshes).toHaveLength(1);
});

test('changes made during a save are sent when the tab closes on another page', async ({ page }) => {
	const { wraps, shirt } = await openCartWithThreeLines(page);
	const held: Route[] = [];
	await page.route('**/api/cart', (route) => void (isSave(route.request()) ? held.push(route) : route.continue()));
	await increment(wraps);
	await expect.poll(() => held.length).toBe(1);
	await increment(shirt);
	await page.getByRole('link', { name: 'Shipping, returns and other policies' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Store policies' })).toBeVisible();
	await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));

	await expect.poll(() => held.length).toBe(2);
	expect(held[1].request().postDataJSON()).toMatchObject({ lines: [{ quantity: 2 }, { quantity: 2 }] });
});

test('leaving the cart right after two changes, one of them on its way, saves both', async ({ page }) => {
	const { wraps, tote, shirt } = await openCartWithThreeLines(page);
	const sent = page.waitForRequest(isSave);
	await increment(wraps);
	await sent;
	await increment(shirt);
	await increment(tote);
	await page.evaluate(() => location.assign('/llms.txt'));
	await page.waitForURL('**/llms.txt');

	await expect(async () => {
		await page.goto('/cart');
		for (const line of [wraps, shirt, tote]) await expect(quantityOf(line)).toHaveValue('2', { timeout: 500 });
	}).toPass({ timeout: 6_000 });
});

test('a failed save says so and keeps the quantities, which the next save sends', async ({ page }) => {
	const { wraps, shirt } = await openCartWithThreeLines(page);
	await page.route('**/api/cart', (route) => route.fulfill({ status: 503 }));
	await increment(wraps);
	await increment(shirt);

	await expect(page.getByText('Your quantities were not saved.').first()).toBeVisible();
	for (const line of [wraps, shirt]) await expect(quantityOf(line)).toHaveValue('2');

	await page.unroute('**/api/cart');
	await page.getByRole('link', { name: 'Check out' }).click();
	await expect(page).toHaveURL(/\/demo-checkout\/?$/u);
	await page.goto('/cart');
	for (const line of [wraps, shirt]) await expect(quantityOf(line)).toHaveValue('2');
});

test('a refused line is said, and all quantities stay on screen until a save goes through', async ({ page }) => {
	const { wraps, shirt } = await openCartWithThreeLines(page);
	await page.route('**/api/cart', (route) =>
		route.continue({ postData: route.request().postData()?.replace('beeswax-wraps', 'linen-overshirt-l') }),
	);
	await increment(wraps);
	await increment(shirt);

	await expect(page.getByText('Not every change was saved.').first()).toBeVisible();
	for (const line of [wraps, shirt]) await expect(quantityOf(line)).toHaveValue('2');

	await page.unroute('**/api/cart');
	const refreshed = page.waitForRequest((request) => new URL(request.url()).pathname === '/cart/');
	await increment(wraps);
	await refreshed;
	await expect(page.locator('cart-count [data-ref="value"]')).toHaveText('6');
	await page.goto('/cart');
	await expect(quantityOf(wraps)).toHaveValue('3');
	await expect(quantityOf(shirt)).toHaveValue('2');
});

/** The network is just slow enough for the second change to land during the first save, and its rest ends after both. */
test('the stock message stays when another line changes while it is on its way', async ({ page }) => {
	const { tote, shirt } = await openCartWithThreeLines(page);
	await slowDownNetwork(page, 50);
	const sent = page.waitForRequest(isSave);
	await quantityOf(tote).fill('10');
	await quantityOf(tote).press('Tab');
	await sent;
	const shirtTotal = shirt.locator('.cart-line__total');
	const oneShirt = await shirtTotal.textContent();
	await increment(shirt);

	await expect(page.getByText('only 3 in stock')).toBeVisible();
	await expect(shirtTotal, 'the page that holds the second change arrived').not.toHaveText(oneShirt!);
	await expect(page.getByText('only 3 in stock')).toBeVisible();
	await expect(quantityOf(shirt)).toHaveValue('2');
});

test('the stock message is said when another line changes before the page with it arrives', async ({ page }) => {
	const { tote, shirt } = await openCartWithThreeLines(page);
	const held: Route[] = [];
	await page.route(
		'**/cart/?notice=short*',
		(route) => void (held.length === 0 ? held.push(route) : route.continue()),
	);
	await quantityOf(tote).fill('10');
	await quantityOf(tote).press('Tab');
	await expect.poll(() => held.length).toBe(1);
	await increment(shirt);

	await expect(page.getByText('only 3 in stock')).toBeVisible();
	await expect(quantityOf(shirt)).toHaveValue('2');
	await expect(quantityOf(tote)).toHaveValue('3');
});

test('the stock message stays until its own line changes', async ({ page }) => {
	const { tote, shirt } = await openCartWithThreeLines(page);
	const message = page.getByText('only 3 in stock');
	await quantityOf(tote).fill('10');
	await quantityOf(tote).press('Tab');
	await expect(message).toBeVisible();

	const refresh = () => page.waitForResponse((response) => new URL(response.url()).pathname === '/cart/');
	await Promise.all([refresh(), increment(shirt)]);
	await expect(page.locator('cart-editor')).not.toHaveAttribute('aria-busy');
	await expect(quantityOf(shirt)).toHaveValue('2');
	await expect(message).toBeVisible();

	await quantityOf(tote).fill('2');
	await quantityOf(tote).press('Tab');
	await expect(page.getByText('in stock, so the cart holds')).toHaveCount(0);
	await expect(quantityOf(tote)).toHaveValue('2');
});

test('the stock message goes when its line was changed elsewhere', async ({ page }) => {
	const { tote, shirt } = await openCartWithThreeLines(page);
	await quantityOf(tote).fill('10');
	await quantityOf(tote).press('Tab');
	await expect(page.getByText('only 3 in stock')).toBeVisible();
	await pageRequest(page).post('/api/cart', {
		form: { intent: 'set', variantId: 'gid://ecoshop/ProductVariant/canvas-tote', quantity: '1' },
		headers: { 'Sec-Fetch-Site': 'same-origin' },
	});
	await increment(shirt);

	await expect(quantityOf(tote)).toHaveValue('1');
	await expect(quantityOf(shirt)).toHaveValue('2');
	await expect(page.getByText('in stock, so the cart holds')).toHaveCount(0);
});

test('a stock message already read does not hold up the checkout', async ({ page }) => {
	const { tote, shirt } = await openCartWithThreeLines(page);
	await quantityOf(tote).fill('10');
	await quantityOf(tote).press('Tab');
	await expect(page.getByText('only 3 in stock')).toBeVisible();

	await increment(shirt);
	await page.getByRole('link', { name: 'Check out' }).click();
	await expect(page).toHaveURL(/\/demo-checkout\/?$/u);
});

test('the shipping and returns panel on a product page opens and closes', async ({ page }) => {
	await page.goto('/products/field-shirt');
	await page.waitForFunction(() => customElements.get('rui-disclosure'));
	const trigger = page.getByRole('button', { name: 'Shipping and returns' });
	const policy = page.getByRole('link', { name: 'Shipping policy' });

	await expect(policy).toBeHidden();
	await trigger.click();
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
	await expect(policy).toBeVisible();
	await trigger.click();
	await expect(policy).toBeHidden();
});

import type { Page, Route } from '@playwright/test';
import { fetchRoute, pageRequest } from '../../base-test.ts';
import { expect, test } from '../../app-fixture.ts';
import { watchForDocumentReload } from '../../utils/document-reload';
import { waitForSentRequests } from '../../utils/sent-requests';
import { warmUpStorefront } from './eco-commerce.warm-up.ts';

const SUBCATEGORY = '/collections/living/seating/lounge-chairs/';
const SUBCATEGORY_PAGE_2 = new RegExp(`${SUBCATEGORY}page/2/$`);

/** Opens the first product of the listing as a full page load, and returns its title. */
async function openFirstProduct(page: Page): Promise<string> {
	await page.goto(SUBCATEGORY);
	const card = page.locator('.product-card').first();
	const title = (await card.locator('.product-card__title').textContent()) ?? '';
	await page.goto((await card.getAttribute('href')) ?? '/');
	await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
	return title;
}

/**
 * Waits until the page's islands are defined and the enhanced ones have connected, so a click goes to the
 * enhanced form rather than the plain one a visitor without JavaScript gets.
 */
async function waitForIslands(page: Page, ...tags: string[]): Promise<void> {
	await page.waitForFunction(
		(names) =>
			names.every((name) => customElements.get(name)) &&
			['add-to-cart', 'cart-link']
				.filter((name) => names.includes(name))
				.every((name) => document.querySelector(name)?.hasAttribute('data-enhanced')),
		tags,
	);
}

async function cartJson(
	page: Page,
): Promise<{ itemCount: number; lines: Array<{ title: string; variantTitle: string; quantity: number }> }> {
	return (await pageRequest(page).get('/api/cart')).json();
}

test.beforeAll(async ({ browser, app }) => {
	test.setTimeout(180_000);
	await warmUpStorefront(browser, app.url);
});

test.describe('eco-commerce template', () => {
	test('the cart and revalidation routes refuse a request from another site, and a cart post without browser headers', async ({
		request,
	}) => {
		const form = { variantId: 'any', quantity: '1' };
		const posts = [
			await request.post('/cart/add', { form, headers: { 'Sec-Fetch-Site': 'cross-site' }, maxRedirects: 0 }),
			await request.post('/cart/add', { form, headers: { Origin: 'https://evil.example' }, maxRedirects: 0 }),
			await request.post('/cart/update', { form, headers: { 'Sec-Fetch-Site': 'same-site' }, maxRedirects: 0 }),
			await request.post('/cart/add', { form, maxRedirects: 0 }),
			await request.post('/api/revalidate', { data: {}, headers: { 'Sec-Fetch-Site': 'cross-site' } }),
		];

		expect(posts.map((response) => response.status())).toEqual([403, 403, 403, 403, 403]);
		expect(await posts[3]!.json()).toEqual({ error: 'Cross-origin request refused' });
	});

	test('revalidation lets a request without browser headers reach its token check, which runs before the body is read', async ({
		request,
	}) => {
		const withoutToken = await request.post('/api/revalidate', {
			data: 'not json',
			headers: { 'Content-Type': 'application/json' },
		});

		expect(withoutToken.status()).toBe(404);
	});

	test('a visitor browses from a collection down to a product, each page listing its children', async ({ page }) => {
		await page.goto('/');
		await page.getByRole('heading', { level: 2, name: 'Living' }).getByRole('link').click();
		await expect(page.getByRole('heading', { level: 1, name: 'Living' })).toBeVisible();

		await page.getByRole('link', { name: 'Seating', exact: true }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Seating' })).toBeVisible();

		await page
			.getByRole('link', { name: /^See all \d+$/ })
			.first()
			.click();
		await expect(page.getByRole('heading', { level: 1, name: 'Lounge chairs' })).toBeVisible();
		const card = page.locator('.product-card').first();
		const title = (await card.locator('.product-card__title').textContent()) ?? '';
		expect(title).toMatch(/lounge chair$/);

		await card.click();
		await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Lounge chairs');
	});

	test('the home page lists every subcategory as a prefetchable link', async ({ page }) => {
		await page.goto('/');

		expect(await page.locator('a.catalog-tile[data-eco-prefetch="viewport"]').count()).toBeGreaterThanOrEqual(96);
	});

	test('a subcategory listing pages through its products with links', async ({ page }) => {
		await page.goto(SUBCATEGORY);
		await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Go to page 2' }).click();

		await expect(page).toHaveURL(SUBCATEGORY_PAGE_2);
		await expect(page.locator('.page-header').getByText('page 2 of 2')).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'Pages' }).locator('[aria-current="page"]')).toHaveText('2');
	});

	test('the search combobox script loads on first interaction, and what was typed meanwhile survives', async ({
		page,
	}) => {
		const requested: string[] = [];
		page.on('request', (request) => requested.push(new URL(request.url()).pathname));
		await page.goto('/');
		await page.waitForFunction(() => customElements.get('cart-link'));
		const searchScripts = await page.evaluate(() => {
			const map = JSON.parse(
				document.querySelector('script[type="ecopages/global-injector-map"]')?.textContent ?? '{}',
			) as Record<string, Record<string, { scripts: string[] }>>;
			return Object.values(map)
				.flatMap((trigger) => Object.entries(trigger))
				.flatMap(([key, rule]) => (key.startsWith('on:interaction:') ? rule.scripts : []))
				.map((script) => new URL(script, document.baseURI).pathname);
		});
		expect(searchScripts.length).toBeGreaterThan(0);
		expect(requested.filter((path) => searchScripts.includes(path))).toEqual([]);

		let releaseScripts = () => {};
		const held = new Promise<void>((resolve) => (releaseScripts = resolve));
		for (const script of searchScripts) {
			await page.route(`**${script}*`, async (route) => {
				await held;
				await route.continue();
			});
		}
		const search = page.getByRole('combobox', { name: 'Search products' });
		await search.click();
		await expect.poll(() => requested.filter((path) => searchScripts.includes(path)).length).toBeGreaterThan(0);
		await search.pressSequentially('chair');
		expect(await page.evaluate(() => !!customElements.get('search-box'))).toBe(false);
		releaseScripts();
		await page.waitForFunction(() => customElements.get('rui-combobox') && customElements.get('search-box'));

		await expect(search).toHaveValue('chair');
		await expect(page.getByRole('option').first()).toBeVisible();
	});

	test('typing "chair" lists matching products, and Enter opens the search page', async ({ page }) => {
		await page.goto('/');
		const search = page.getByRole('combobox', { name: 'Search products' });
		await search.click();
		await search.pressSequentially('chair');

		const options = page.getByRole('option');
		await expect(options.first()).toBeVisible();
		await expect(options.filter({ hasNotText: /chair/i })).toHaveCount(0);

		await search.press('Escape');
		await search.press('Enter');
		await expect(page).toHaveURL(/\/search\/?\?q=chair$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Results for “chair”' })).toBeVisible();
	});

	test('the search form and a sort change in the filter bar are client navigations', async ({ page }) => {
		await page.goto('/');
		const expectNoReloadBySearch = await watchForDocumentReload(page);
		await page.locator('search-box input[name="q"]').fill('chair');
		await page.locator('search-box input[name="q"]').press('Enter');
		await expect(page).toHaveURL(/\/search\/?\?q=chair$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Results for \u201cchair\u201d' })).toBeVisible();
		await expectNoReloadBySearch();

		await page.goto(SUBCATEGORY);
		const expectNoReloadBySort = await watchForDocumentReload(page);
		await page.waitForFunction(() => customElements.get('product-filters'));
		await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
		await page.getByLabel('Sort by').selectOption('price-asc');
		await expect(page).toHaveURL(/\/search\/?\?in=lounge-chairs&min=&max=&sort=price-asc$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Lounge chairs' })).toBeVisible();
		await expectNoReloadBySort();
	});

	test('checking a material filters the listing without a submit, and keeps its dropdown open', async ({ page }) => {
		await page.goto(SUBCATEGORY);
		await page.waitForFunction(
			() => customElements.get('product-filters') && customElements.get('rui-checkbox-group'),
		);
		const menu = page.locator('product-filters details[data-menu="material"]');
		await menu.locator('summary').click();
		const material = menu.locator('input[name="material"]').first();
		const value = (await material.getAttribute('value')) ?? '';
		await material.check({ force: true });

		await expect(page).toHaveURL(
			new RegExp(`/search/\\?in=lounge-chairs&min=&max=&material=${value}&sort=featured$`),
		);
		await expect(menu).toHaveAttribute('open', '');
		await expect(page.locator('product-filters [role="status"]')).toHaveText(/^\d+ products?$/);
		await expect
			.poll(async () => {
				const titles = await page.locator('.product-card__title').allTextContents();
				return titles.length > 0 && titles.every((title) => title.toLowerCase().includes(value));
			})
			.toBe(true);
	});

	test('a material checked just before the listing of the one before it arrives is filtered too', async ({
		page,
	}) => {
		await page.goto(SUBCATEGORY);
		await page.waitForFunction(
			() => customElements.get('product-filters') && customElements.get('rui-checkbox-group'),
		);
		const release = Promise.withResolvers<void>();
		await page.route('**/search/?*', async (route) => {
			const response = await fetchRoute(route);
			await release.promise;
			await route.fulfill({ response }).catch(() => {});
		});
		const menu = page.locator('product-filters details[data-menu="material"]');
		await menu.locator('summary').click();
		const materials = menu.locator('input[name="material"]');
		const [first, second] = await materials.evaluateAll((inputs) =>
			inputs.map((input) => (input as HTMLInputElement).value),
		);

		const answered = page.waitForRequest((request) => request.url().includes(`material=${first}`));
		await materials.nth(0).check({ force: true });
		await answered;
		await materials.nth(1).check({ force: true });
		release.resolve();

		await expect(page).toHaveURL(new RegExp(`material=${first}&material=${second}&`));
		await expect(materials.nth(0)).toBeChecked();
		await expect(materials.nth(1)).toBeChecked();
	});

	/** Opens a listing and its price dropdown, and returns the two prices and a count of the pages opened since. */
	async function openPrices(page: Page) {
		await page.goto(SUBCATEGORY);
		await page.waitForFunction(
			() => customElements.get('product-filters') && customElements.get('rui-checkbox-group'),
		);
		await page.locator('product-filters summary', { hasText: 'Price' }).click();
		const entries = await page.evaluate(() => history.length);
		return {
			min: page.getByRole('spinbutton', { name: 'Min' }),
			max: page.getByRole('spinbutton', { name: 'Max' }),
			pagesOpened: async () => (await page.evaluate(() => history.length)) - entries,
		};
	}

	test('prices typed one after the other are applied together when the visitor moves on', async ({ page }) => {
		const { min, max, pagesOpened } = await openPrices(page);

		await min.pressSequentially('50', { delay: 120 });
		await min.press('Tab');
		await max.pressSequentially('1500', { delay: 120 });
		for (let press = 0; press < 10; press++) await max.press('ArrowUp');
		await expect(max).toHaveValue('1510');
		expect(await pagesOpened()).toBe(0);
		await max.press('Tab');

		await expect(page).toHaveURL(/min=50&max=1510&/);
		await expect(max).toHaveValue('1510');
		await expect(page.locator('product-filters summary', { hasText: 'Material' })).toBeFocused();
		expect(await pagesOpened()).toBe(1);

		await max.fill('1200');
		await max.press('Enter');
		await expect(page).toHaveURL(/min=50&max=1200&/);
		await expect(max).toBeFocused();
		expect(await pagesOpened()).toBe(2);
		await page.keyboard.type('0');
		await expect(max).toHaveValue('12000');
	});

	test('a price with decimals is applied with the material checked after it', async ({ page }) => {
		const { min } = await openPrices(page);
		const material = page.locator('product-filters details[data-menu="material"]');

		await min.fill('1.5');
		await material.locator('summary').click();
		await material.locator('input[name="material"]').first().check({ force: true });

		await expect(page).toHaveURL(/min=1\.5&max=&material=/);
	});

	test('a price the browser refuses is shown when another filter is chosen, and both apply once it is corrected', async ({
		page,
	}) => {
		const { min, pagesOpened } = await openPrices(page);
		const material = page.locator('product-filters details[data-menu="material"]');

		await min.fill('-5');
		await material.locator('summary').click();
		await expect(material).toHaveAttribute('open', '');
		await material.locator('input[name="material"]').first().check({ force: true });

		await expect(min).toBeFocused();
		await expect(material).not.toHaveAttribute('open');
		expect(await pagesOpened()).toBe(0);
		await min.fill('5');
		await min.press('Enter');
		await expect(page).toHaveURL(/min=5&max=&material=/);
	});

	test('a material chosen beside a price the browser refuses applies once the price is cleared', async ({ page }) => {
		const { min, pagesOpened } = await openPrices(page);
		const material = page.locator('product-filters details[data-menu="material"]');

		await min.fill('-5');
		await material.locator('summary').click();
		await material.locator('input[name="material"]').first().check({ force: true });
		await expect(min).toBeFocused();
		expect(await pagesOpened()).toBe(0);
		await min.clear();
		await min.press('Tab');
		await page.keyboard.press('Tab');

		await expect(page).toHaveURL(/min=&max=&material=/);
		await expect(material.locator('input[name="material"]').first()).toBeChecked();
		expect(await pagesOpened()).toBe(1);
	});

	test('a price is applied when its field loses the focus to nothing, as "Done" on a phone does', async ({
		page,
	}) => {
		const { min } = await openPrices(page);

		await min.fill('50');
		await min.blur();

		await expect(page).toHaveURL(/min=50&max=&/);
	});

	test('a slow click on the next dropdown applies a price and opens that dropdown', async ({ page }) => {
		const { min, max } = await openPrices(page);
		const material = page.locator('product-filters details[data-menu="material"]');

		await min.fill('50');
		await max.fill('1500');
		await material.locator('summary').hover();
		const searches: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/search/?')) searches.push(request.url());
		});
		await page.mouse.down();
		await expect(material.locator('summary')).toBeFocused();
		await waitForSentRequests(page);
		expect(searches, 'the prices wait for the click to end').toEqual([]);
		await page.mouse.up();

		await expect(page).toHaveURL(/min=50&max=1500&/);
		await expect(material).toHaveAttribute('open', '');
	});

	test('a price typed while the page of another filter arrives is kept', async ({ page }) => {
		const { min } = await openPrices(page);
		const release = Promise.withResolvers<void>();
		await page.route('**/search/?*', async (route) => {
			const response = await fetchRoute(route);
			await release.promise;
			await route.fulfill({ response }).catch(() => {});
		});

		const asked = page.waitForRequest((request) => request.url().includes('sort=price-asc'));
		await page.getByLabel('Sort by').selectOption('price-asc');
		await asked;
		await min.pressSequentially('12');
		release.resolve();
		await expect(page).toHaveURL(/min=&max=&sort=price-asc$/);
		await expect(min).toBeFocused();
		await page.keyboard.type('5');
		await expect(min).toHaveValue('125');
		await min.press('Enter');

		await expect(page).toHaveURL(/min=125&max=&sort=price-asc$/);
	});

	test('a visitor who types a price and follows a link gets the page of the link', async ({ page }) => {
		const { min } = await openPrices(page);

		const priceSearches: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('min=50')) priceSearches.push(request.url());
		});
		await min.fill('50');
		await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Seating' }).click();

		await expect(page.getByRole('heading', { level: 1, name: 'Seating' })).toBeVisible();
		await waitForSentRequests(page);
		expect(priceSearches).toEqual([]);
		await expect(page).toHaveURL(/\/collections\/living\/seating\/$/);
	});

	test('the header count goes up when a visitor adds a product, without a page load', async ({ page }) => {
		const [first] = (await (await pageRequest(page).get('/api/products?in=lounge-chairs&pageSize=1')).json()).items;
		const { variants } = await (await pageRequest(page).get(`/api/products/${first.handle}`)).json();
		await pageRequest(page).post('/cart/add', {
			form: { variantId: variants[0].id, quantity: '2' },
			headers: { 'Sec-Fetch-Site': 'same-origin' },
		});
		await openFirstProduct(page);
		const count = page.locator('cart-link [data-ref="count"]');
		await expect(count).toHaveText('2');
		await page.evaluate(() => {
			(window as Window & { __loadMarker?: boolean }).__loadMarker = true;
		});

		await waitForIslands(page, 'add-to-cart', 'cart-link', 'cart-drawer');
		await page.getByRole('button', { name: 'Add to cart' }).click();

		await expect(count).toHaveText('3');
		await expect(page.getByRole('dialog', { name: 'Your cart' })).toBeVisible();
		expect(await page.evaluate(() => (window as Window & { __loadMarker?: boolean }).__loadMarker)).toBe(true);
		expect((await cartJson(page)).itemCount).toBe(3);
	});

	test('returning to the order page after another addition shows the new line without a full page load', async ({
		page,
	}) => {
		const title = await openFirstProduct(page);
		await waitForIslands(page, 'add-to-cart', 'cart-link', 'cart-drawer', 'rui-toaster');
		await page.evaluate(() => {
			(window as Window & { __loadMarker?: boolean }).__loadMarker = true;
		});
		const addToCart = async () => {
			const stored = page.waitForResponse((response) => response.url().endsWith('/cart/add'));
			await page.getByRole('button', { name: 'Add to cart' }).click();
			await stored;
		};
		const reviewOrder = async () => {
			await page.getByRole('dialog', { name: 'Your cart' }).getByRole('link', { name: 'Review order' }).click();
			await expect(page.getByRole('heading', { level: 1, name: 'Your order' })).toBeVisible();
			await expect(page.getByRole('dialog', { name: 'Your cart' })).toBeHidden();
		};

		await addToCart();
		await expect(page.locator('cart-link [data-ref="count"]')).toHaveText('1');
		await reviewOrder();
		await expect(page.locator('main').getByRole('spinbutton', { name: `Quantity of ${title}` })).toHaveValue('1');

		await page.locator('main').getByRole('link', { name: title }).click();
		await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
		await addToCart();
		await expect(page.locator('cart-link [data-ref="count"]')).toHaveText('2');
		await reviewOrder();

		await expect(page.locator('main').getByRole('spinbutton', { name: `Quantity of ${title}` })).toHaveValue('2');
		expect(await page.evaluate(() => (window as Window & { __loadMarker?: boolean }).__loadMarker)).toBe(true);
	});

	test('the order page saves a quantity from its stepper, with no Update button', async ({ page }) => {
		const [first] = (await (await pageRequest(page).get('/api/products?in=lounge-chairs&pageSize=1')).json()).items;
		const { variants } = await (await pageRequest(page).get(`/api/products/${first.handle}`)).json();
		await pageRequest(page).post('/cart/add', {
			form: { variantId: variants[0].id, quantity: '1' },
			headers: { 'Sec-Fetch-Site': 'same-origin' },
		});
		await page.goto('/order');
		await waitForIslands(page, 'order-lines', 'rui-number-field');
		const line = page.locator('main .order-line').first();
		await expect(line.getByRole('button', { name: 'Update' })).toBeHidden();

		await line.getByRole('button', { name: 'Increment' }).click();
		await line.getByRole('button', { name: 'Increment' }).click();

		await expect.poll(async () => (await cartJson(page)).itemCount).toBe(3);
		await expect(line.getByRole('spinbutton', { name: `Quantity of ${first.title}` })).toHaveValue('3');
		await expect(page.locator('cart-link [data-ref="count"]')).toHaveText('3');
	});

	test('the chosen finish is carried into the cart line', async ({ page }) => {
		await openFirstProduct(page);
		await waitForIslands(page, 'add-to-cart', 'rui-radio-group', 'cart-drawer');
		const finish = page.locator('add-to-cart .rui-radio').nth(1);
		const finishName = ((await finish.textContent()) ?? '').trim();
		await finish.click();

		await page.getByRole('button', { name: 'Add to cart' }).click();
		await expect(page.getByRole('dialog', { name: 'Your cart' })).toBeVisible();

		expect((await cartJson(page)).lines).toEqual([
			expect.objectContaining({ variantTitle: finishName, quantity: 1 }),
		]);
	});

	test('adding a product opens the cart drawer, where a line can be removed', async ({ page }) => {
		const title = await openFirstProduct(page);
		await waitForIslands(page, 'add-to-cart', 'cart-link', 'cart-drawer');
		await page.getByRole('button', { name: 'Add to cart' }).click();

		const drawer = page.getByRole('dialog', { name: 'Your cart' });
		await expect(drawer.getByRole('link', { name: title })).toBeVisible();

		await drawer.getByRole('button', { name: `Remove ${title}` }).click();
		await expect(drawer.getByText('Your cart is empty.')).toBeVisible();
		await expect(page.locator('cart-link [data-ref="count"]')).toBeHidden();
	});

	test('the header cart opens the drawer on the same page, and "Review order" goes to the order page', async ({
		page,
	}) => {
		await page.goto('/');
		await waitForIslands(page, 'cart-link', 'cart-drawer');
		await page.getByRole('link', { name: /^Cart/ }).click();

		const drawer = page.getByRole('dialog', { name: 'Your cart' });
		await expect(drawer).toBeVisible();
		await expect(page).toHaveURL(/\/$/);

		await drawer.getByRole('link', { name: 'Review order' }).click();
		await expect(page).toHaveURL(/\/order\/?$/);
	});

	test('two quantity changes in the drawer reach the store in order, and the drawer shows the last', async ({
		page,
	}) => {
		const title = await openFirstProduct(page);
		await waitForIslands(page, 'add-to-cart', 'cart-link', 'cart-drawer');
		await page.getByRole('button', { name: 'Add to cart' }).click();
		const quantity = page.getByRole('dialog', { name: 'Your cart' }).getByRole('spinbutton', {
			name: `Quantity of ${title}`,
		});
		await expect(quantity).toHaveValue('1');

		let firstIntercepted!: () => void;
		const firstHeld = new Promise<void>((resolve) => (firstIntercepted = resolve));
		let releaseFirst!: () => void;
		const firstReleased = new Promise<void>((resolve) => (releaseFirst = resolve));
		let held = false;
		await page.route('**/cart/update', async (route) => {
			if (!held) {
				held = true;
				firstIntercepted();
				await firstReleased;
			}
			await route.fulfill({ response: await fetchRoute(route) });
		});

		await quantity.fill('2');
		await quantity.press('Tab');
		await firstHeld;
		await quantity.fill('3');
		await quantity.press('Tab');
		releaseFirst();

		await expect.poll(async () => (await cartJson(page)).itemCount).toBe(3);
		await expect(quantity).toHaveValue('3');
		await expect(page.locator('cart-link [data-ref="count"]')).toHaveText('3');
	});

	/** Adds one of each of the first two lounge chairs, opens the order page, and returns their lines. */
	async function openOrderWithTwoLines(
		page: Page,
		islands = ['order-lines', 'rui-number-field', 'cart-link', 'cart-drawer'],
	) {
		const { items } = await (await pageRequest(page).get('/api/products?in=lounge-chairs&pageSize=2')).json();
		const lines: Array<{ title: string; variantId: string }> = [];
		for (const { handle, title } of items as Array<{ handle: string; title: string }>) {
			const { variants } = await (await pageRequest(page).get(`/api/products/${handle}`)).json();
			await pageRequest(page).post('/cart/add', {
				form: { variantId: variants[0].id, quantity: '1' },
				headers: { 'Sec-Fetch-Site': 'same-origin' },
			});
			lines.push({ title, variantId: variants[0].id });
		}
		await page.goto('/order');
		await waitForIslands(page, ...islands);
		return lines as [(typeof lines)[number], (typeof lines)[number]];
	}

	test('quick changes on two lines and a removal in between reach a slow store in order', async ({ page }) => {
		const [chair, lounger] = await openOrderWithTwoLines(page);
		const expectNoReload = await watchForDocumentReload(page);
		const isLoungerQuantity = (body: string | null) =>
			Boolean(body?.includes(lounger.variantId)) && !/name="quantity"\s+0\s/u.test(body!);
		await page.route('**/cart/update', async (route) => {
			const delay = isLoungerQuantity(route.request().postData()) ? 1_500 : 200;
			await new Promise((resolve) => setTimeout(resolve, delay));
			await route.fulfill({ response: await fetchRoute(route) });
		});
		const line = (title: string) => page.locator('main .order-line', { hasText: title });
		const loungerSent = page.waitForRequest(
			(request) => request.url().endsWith('/cart/update') && isLoungerQuantity(request.postData()),
		);

		await line(chair.title).getByRole('button', { name: 'Increment' }).click();
		await line(lounger.title).getByRole('button', { name: 'Increment' }).click();
		const loungerAnswered = (await loungerSent).response();
		expect(await line(lounger.title).getByRole('spinbutton').inputValue()).toBe('2');
		await line(lounger.title)
			.getByRole('button', { name: `Remove ${lounger.title}` })
			.click();
		await loungerAnswered;

		await expect(line(lounger.title)).toHaveCount(0);
		await expect(line(chair.title).getByRole('spinbutton')).toHaveValue('2');
		expect((await cartJson(page)).lines).toMatchObject([{ title: chair.title, quantity: 2 }]);
		await expectNoReload();
	});

	test('leaving the page sends a change on its way, one that waits and one that rests', async ({ page }) => {
		const [chair, lounger] = await openOrderWithTwoLines(page);
		const held: Route[] = [];
		await page.route('**/cart/update', (route) => void held.push(route));
		const line = (title: string) => page.locator('main .order-line', { hasText: title });
		await line(chair.title).getByRole('button', { name: 'Increment' }).click();
		await expect.poll(() => held.length).toBe(1);

		await line(chair.title)
			.getByRole('button', { name: `Remove ${chair.title}` })
			.click();
		await line(lounger.title).getByRole('button', { name: 'Increment' }).click();
		await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));

		await expect.poll(() => held.length).toBe(3);
		const sent = held.slice(1).map((route) => route.request().postData() ?? '');
		expect(sent.find((body) => body.includes(chair.variantId))).toMatch(/name="quantity"\s+0\s/u);
		expect(sent.find((body) => body.includes(lounger.variantId))).toMatch(/name="quantity"\s+2\s/u);
	});

	test('a change made right before a reload is saved', async ({ page }) => {
		const [chair] = await openOrderWithTwoLines(page);
		const line = page.locator('main .order-line', { hasText: chair.title });
		await line.getByRole('button', { name: 'Increment' }).click();
		await page.evaluate(() => location.reload());

		await expect
			.poll(async () => (await cartJson(page)).lines.find(({ title }) => title === chair.title)?.quantity)
			.toBe(2);
	});

	test('a change is saved when the visitor leaves before the cart drawer has loaded', async ({ page }) => {
		await page.route(/cart-drawer\.script/u, (route) => route.abort());
		const [chair] = await openOrderWithTwoLines(page, ['order-lines', 'rui-number-field']);
		const line = page.locator('main .order-line', { hasText: chair.title });
		await line.getByRole('button', { name: 'Increment' }).click();
		expect(await page.evaluate(() => customElements.get('cart-drawer') === undefined)).toBe(true);
		await page.evaluate(() => location.assign('/api/cart'));

		await expect
			.poll(async () => (await cartJson(page)).lines.find(({ title }) => title === chair.title)?.quantity)
			.toBe(2);
	});

	/** The page's clock moves only when the test moves it, so the second change rests until the test ends its rest. */
	test('a line removed while its change rests stays removed after the answer to another line', async ({ page }) => {
		const [chair, lounger] = await openOrderWithTwoLines(page);
		await page.clock.install();
		await page.clock.pauseAt(Date.now() + 60_000);
		const line = (title: string) => page.locator('main .order-line', { hasText: title });
		const chairAnswered = page.waitForResponse('**/cart/update');
		await line(chair.title).getByRole('button', { name: 'Increment' }).click();
		await page.clock.runFor(250);
		await line(lounger.title).getByRole('button', { name: 'Increment' }).click();
		await page.clock.runFor(150);
		await (await chairAnswered).finished();
		await page.clock.runFor(100);
		await line(lounger.title)
			.getByRole('button', { name: `Remove ${lounger.title}` })
			.click();
		await page.clock.runFor(1_000);
		await page.clock.resume();

		await expect(line(lounger.title), 'the page renders once no change waits or rests').toHaveCount(0);
		expect((await cartJson(page)).lines).toMatchObject([{ title: chair.title, quantity: 2 }]);
	});

	test('changes in the drawer over a slow order page keep the drawer open', async ({ page }) => {
		const lines = await openOrderWithTwoLines(page);
		const expectNoReload = await watchForDocumentReload(page);
		await page.route(/\/order\/?$/u, async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 1_500));
			await route.fulfill({ response: await fetchRoute(route) });
		});
		await page.locator('cart-link').getByRole('link').click();
		const drawer = page.getByRole('dialog', { name: 'Your cart' });
		for (const { title } of lines) {
			const answered = page.waitForResponse('**/cart/update');
			await drawer
				.locator('.cart-lines__line', { hasText: title })
				.getByRole('button', { name: 'Increment' })
				.click();
			await answered;
		}

		for (const { title } of lines) {
			const line = page.locator('main .order-line', { hasText: title });
			await expect(line.locator('.order-line__quantity input[name="quantity"]')).toHaveValue('2');
		}
		await expect(drawer).toBeVisible();
		await expectNoReload();
	});

	test('a product the visitor opened shows under "Recently viewed" on the next product page', async ({ page }) => {
		const first = await openFirstProduct(page);
		await page.waitForFunction((title) => localStorage.getItem('store:recently-viewed')?.includes(title), first);
		await page.goto(SUBCATEGORY);
		await page.locator('.product-card').nth(1).click();

		const strip = page.getByRole('region', { name: 'Recently viewed' });
		await strip.scrollIntoViewIfNeeded();
		await expect(strip.getByRole('link', { name: first })).toBeVisible();
	});

	test('a refused addition takes the header count back and says why', async ({ page }) => {
		const [first] = (await (await pageRequest(page).get('/api/products?in=lounge-chairs&pageSize=1')).json()).items;
		const { variants } = await (await pageRequest(page).get(`/api/products/${first.handle}`)).json();
		await pageRequest(page).post('/cart/add', {
			form: { variantId: variants[0].id, quantity: '99' },
			headers: { 'Sec-Fetch-Site': 'same-origin' },
		});
		await openFirstProduct(page);
		const count = page.locator('cart-link [data-ref="count"]');
		await expect(count).toHaveText('99');

		await waitForIslands(page, 'add-to-cart', 'cart-link', 'rui-toaster');
		await page.getByRole('button', { name: 'Add to cart' }).click();

		await expect(page.getByText(/Your cart is full/u).first()).toBeVisible();
		await expect(count).toHaveText('99');
		expect((await cartJson(page)).itemCount).toBe(99);
	});

	test('two tabs that add different products at the same moment both land in the cart', async ({ context }) => {
		const [chair, lamp] = (
			await (await pageRequest(context).get('/api/products?in=lounge-chairs&pageSize=2')).json()
		).items;
		const variantOf = async (handle: string): Promise<string> =>
			(await (await pageRequest(context).get(`/api/products/${handle}`)).json()).variants[0].id;
		const [chairVariant, lampVariant] = await Promise.all([variantOf(chair.handle), variantOf(lamp.handle)]);
		await pageRequest(context).post('/cart/add', {
			form: { variantId: chairVariant, quantity: '1' },
			headers: { 'Sec-Fetch-Site': 'same-origin' },
		});
		const [tabA, tabB] = await Promise.all([context.newPage(), context.newPage()]);
		await Promise.all([tabA.goto('/order'), tabB.goto('/order')]);

		const add = (tab: Page, variantId: string) =>
			tab.evaluate(
				(id) =>
					fetch('/cart/add', {
						method: 'POST',
						headers: { accept: 'application/json' },
						body: new URLSearchParams({ variantId: id, quantity: '1' }),
					}).then((response) => response.status),
				variantId,
			);
		expect(await Promise.all([add(tabA, chairVariant), add(tabB, lampVariant)])).toEqual([200, 200]);

		const cart = await cartJson(tabA);
		expect(cart.lines.map((line) => [line.title, line.quantity])).toEqual([
			[chair.title, 2],
			[lamp.title, 1],
		]);
	});

	test('a tampered cart cookie shows an empty order, not an error page', async ({ page, context, baseURL }) => {
		await context.addCookies([{ name: 'store_cart', value: 'W1siMTpvYWsiLDFdXQ.forged', url: baseURL! }]);

		const response = await page.goto('/order');

		expect(response?.status()).toBe(200);
		await expect(page.getByText('Your cart is empty.')).toBeVisible();
	});
});

test.describe('eco-commerce template without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('submitting "Add to cart" opens the order page with the product once, in the default finish', async ({
		page,
	}) => {
		const title = await openFirstProduct(page);
		const finish = ((await page.locator('add-to-cart .rui-radio').first().textContent()) ?? '').trim();

		await page.getByRole('button', { name: 'Add to cart' }).click();

		await expect(page).toHaveURL(/\/order\/?$/);
		await expect(page.getByRole('link', { name: title })).toBeVisible();
		await expect(page.getByText(`${finish} ·`)).toBeVisible();
		await expect(page.getByLabel(`Quantity of ${title}`)).toHaveValue('1');
	});

	test('a second finish chosen on the product page is the one posted', async ({ page }) => {
		await openFirstProduct(page);
		const second = page.locator('add-to-cart .rui-radio').nth(1);
		const finish = ((await second.textContent()) ?? '').trim();
		await expect(page.locator('add-to-cart input[type="radio"]').first()).toBeChecked();
		await second.click();

		await page.getByRole('button', { name: 'Add to cart' }).click();

		await expect(page).toHaveURL(/\/order\/?$/);
		await expect(page.getByText(`${finish} ·`)).toBeVisible();
	});

	test('a listing page links to its neighbours, with the current page marked', async ({ page }) => {
		await page.goto(SUBCATEGORY);
		const pages = page.getByRole('navigation', { name: 'Pages' });
		await expect(pages.locator('[aria-current="page"]')).toHaveText('1');
		await pages.getByRole('link', { name: 'Go to page 2' }).click();

		await expect(page).toHaveURL(SUBCATEGORY_PAGE_2);
		await expect(pages.locator('[aria-current="page"]')).toHaveText('2');
		await expect(pages.getByRole('link', { name: 'Go to previous page' })).toHaveAttribute('href', SUBCATEGORY);
	});

	test('the search form and the filter form are plain GET forms', async ({ page }) => {
		await page.goto('/');
		await page.locator('search-box input[name="q"]').fill('chair');
		await page.locator('search-box input[name="q"]').press('Enter');
		await expect(page).toHaveURL(/\/search\/?\?q=chair$/);

		await page.goto(SUBCATEGORY);
		await page.getByLabel('Sort by').selectOption('price-asc');
		await page.getByRole('button', { name: 'Apply' }).click();

		await expect(page).toHaveURL(/\/search\/?\?in=lounge-chairs&min=&max=&sort=price-asc$/);
		const prices = await page
			.locator('.product-card__price')
			.evaluateAll((elements) =>
				elements.map((element) => Number(element.firstChild?.textContent?.replace(/[^0-9.]/g, ''))),
			);
		expect(prices.length).toBeGreaterThan(1);
		expect(prices).toEqual([...prices].sort((a, b) => a - b));
	});
});

import { describe, expect, it } from 'vitest';
import { createDemoProvider } from '@/lib/commerce/demo/demo-provider';
import cartFixture from '@/lib/commerce/shopify/__fixtures__/cart.json';
import { createShopifyProvider } from '@/lib/commerce/shopify/shopify-provider.server';
import type { CartLineQuantity, CommerceProvider } from '@/lib/commerce/types';
import { CART_COOKIE, cartCookieFor, readCartId } from './cart-cookie';
import {
	cartActionSchema,
	handleCartGet,
	handleCartPost as applyCartAction,
	redirectInvalidPost,
	type SavedLines,
} from './cart-endpoint.server';
import { LINES_REFUSED } from './cart-messages';

const provider = createDemoProvider();

/**
 * Runs what the Endpoint runs: Ecopages parses the form body and validates it against `schema.body`, then calls the
 * handler with the result. The parse here stands in for the framework's.
 */
async function handleCartPost(request: Request, target: CommerceProvider): Promise<Response> {
	const fields = Object.fromEntries(await request.clone().formData());
	return applyCartAction(request, target, cartActionSchema.parse(fields));
}

const fieldShirtM = 'gid://ecoshop/ProductVariant/field-shirt-m';
const canvasTote = 'gid://ecoshop/ProductVariant/canvas-tote';
const soldOut = 'gid://ecoshop/ProductVariant/linen-overshirt-l';

function formPost(
	fields: Record<string, string>,
	headers: Record<string, string> = {},
	url = 'https://shop.test/api/cart',
): Request {
	return new Request(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
		body: new URLSearchParams(fields),
	});
}

function cartRequest(cookie: string): Request {
	return new Request('https://shop.test/api/cart', { method: 'POST', headers: { cookie } });
}

function cookieFrom(response: Response): string {
	const header = response.headers.get('set-cookie') ?? '';
	return header.split(';')[0] ?? '';
}

async function cartFrom(response: Response) {
	return provider.getCart(readCartId(new Headers({ cookie: cookieFrom(response) })) ?? '');
}

describe('cart endpoint without JavaScript', () => {
	it('adds the posted variant, stores the cart in a cookie and redirects to the cart', async () => {
		const response = await handleCartPost(
			formPost({ intent: 'add', variantId: fieldShirtM, quantity: '2' }),
			provider,
		);

		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe('/cart/');
		const setCookie = response.headers.get('set-cookie') ?? '';
		expect(setCookie).toMatch(new RegExp(`^${CART_COOKIE}=`, 'u'));
		expect(setCookie).toMatch(/HttpOnly/u);
		expect(setCookie).toMatch(/SameSite=Lax/u);
		expect(setCookie).toMatch(/Secure/u);
		expect((await cartFrom(response))?.lines[0]).toMatchObject({ variantId: fieldShirtM, quantity: 2 });
	});

	it('redirects to the cart with the shortage when the store held fewer than the form asked for', async () => {
		const response = await handleCartPost(
			formPost({ intent: 'add', variantId: canvasTote, quantity: '5' }),
			provider,
		);

		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe(
			`/cart/?notice=short&line=${encodeURIComponent(canvasTote)}&wanted=5&held=3`,
		);
	});

	it('leaves Secure off the cookie on plain http, so it works on localhost', async () => {
		const response = await handleCartPost(
			formPost({ intent: 'add', variantId: fieldShirtM }, {}, 'http://localhost:3000/api/cart'),
			provider,
		);

		expect(response.headers.get('set-cookie')).not.toMatch(/Secure/u);
	});

	it('changes the cart named by the cookie', async () => {
		const added = await handleCartPost(formPost({ intent: 'add', variantId: fieldShirtM }), provider);
		const cookie = cookieFrom(added);

		const second = await handleCartPost(formPost({ intent: 'add', variantId: canvasTote }, { cookie }), provider);
		expect((await cartFrom(second))?.lines.map((line) => line.variantId)).toEqual([fieldShirtM, canvasTote]);

		const removed = await handleCartPost(
			formPost({ intent: 'set', variantId: fieldShirtM, quantity: '0' }, { cookie: cookieFrom(second) }),
			provider,
		);
		expect((await cartFrom(removed))?.lines.map((line) => line.variantId)).toEqual([canvasTote]);
	});

	it('sets every line of one post, and answers with the totals and the notice of a line that is short', async () => {
		const added = await handleCartPost(formPost({ intent: 'add', variantId: fieldShirtM }), provider);
		const response = await applyCartAction(
			new Request('https://shop.test/api/cart', { method: 'POST', headers: { cookie: cookieFrom(added) } }),
			provider,
			{
				intent: 'set-lines',
				lines: [
					{ variantId: fieldShirtM, quantity: 0 },
					{ variantId: canvasTote, quantity: 5 },
				],
			},
		);

		expect((await cartFrom(response))?.lines).toMatchObject([{ variantId: canvasTote, quantity: 3 }]);
		expect(await response.json()).toMatchObject({
			totalQuantity: 3,
			cartUrl: `/cart/?notice=short&line=${encodeURIComponent(canvasTote)}&wanted=5&held=3`,
		});
	});

	it('refuses every line of a post that holds a refused one', async () => {
		const added = await handleCartPost(formPost({ intent: 'add', variantId: fieldShirtM }), provider);
		const refused = await applyCartAction(cartRequest(cookieFrom(added)), provider, {
			intent: 'set-lines',
			lines: [
				{ variantId: fieldShirtM, quantity: 4 },
				{ variantId: soldOut, quantity: 1 },
			],
		});

		expect(refused.status).toBe(409);
		expect(refused.headers.get('set-cookie')).toBeNull();
		expect(await refused.json()).toEqual({ error: LINES_REFUSED });
	});

	it('redirects back with a notice when the provider refuses the change', async () => {
		const refused = await handleCartPost(formPost({ intent: 'add', variantId: soldOut }), provider);

		expect(refused.status).toBe(303);
		expect(refused.headers.get('location')).toBe('/cart/?notice=refused');
	});

	it('lets a backend failure through instead of reporting it as a refused item', async () => {
		const failing: CommerceProvider = {
			...provider,
			addToCart: async () => {
				throw new Error('Storefront API answered 503');
			},
		};

		await expect(handleCartPost(formPost({ intent: 'add', variantId: fieldShirtM }), failing)).rejects.toThrow(
			'503',
		);
	});
});

describe('cart saves whose answers arrive out of order', () => {
	/** Keeps cookies as a browser does: the last answer to arrive replaces the cookies it names. */
	function createBrowser() {
		const cookies = new Map<string, string>();
		const cookieHeader = () => Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; ');
		return {
			receive(response: Response): void {
				const [name, value] = cookieFrom(response).split('=') as [string, string];
				cookies.set(name, value);
			},
			setQuantity: (variantId: string, quantity: number, leaving?: boolean) =>
				applyCartAction(cartRequest(cookieHeader()), provider, {
					intent: 'set-lines',
					lines: [{ variantId, quantity }],
					leaving,
				}),
			async quantities(): Promise<number[]> {
				const cart = await provider.getCart(readCartId(new Headers({ cookie: cookieHeader() })) ?? '');
				return cart?.lines.map((line) => line.quantity) ?? [];
			},
		};
	}

	it('keeps what the shopper left with when the answer to an older save arrives last', async () => {
		const browser = createBrowser();
		const older = await browser.setQuantity(fieldShirtM, 2);
		const last = await browser.setQuantity(fieldShirtM, 3, true);

		browser.receive(last);
		browser.receive(older);

		expect(await browser.quantities()).toEqual([3]);
	});

	it('takes the changes made after the shopper came back, and keeps what they left with the next time', async () => {
		const browser = createBrowser();
		browser.receive(await browser.setQuantity(fieldShirtM, 2, true));
		browser.receive(await browser.setQuantity(fieldShirtM, 4));
		expect(await browser.quantities()).toEqual([4]);

		const older = await browser.setQuantity(fieldShirtM, 5);
		const last = await browser.setQuantity(fieldShirtM, 6, true);
		browser.receive(last);
		browser.receive(older);

		expect(await browser.quantities()).toEqual([6]);
	});
});

describe('cart page script on a Shopify store', () => {
	const { cart } = cartFixture.data;
	const [held] = cart.lines.nodes;
	const heldVariant = held!.merchandise.id;
	const secondVariant = 'gid://shopify/ProductVariant/4470000000009';
	const second = {
		...held!,
		id: 'gid://shopify/CartLine/2',
		merchandise: { ...held!.merchandise, id: secondVariant },
	};
	const cartOf = (...nodes: (typeof second)[]) => ({ ...cart, lines: { ...cart.lines, nodes } });
	const changed = (alias: string, nodes: (typeof second)[], warnings: object[] = []) => ({
		data: { [alias]: { cart: cartOf(...nodes), userErrors: [], warnings } },
	});

	/** Posts `lines` to a Shopify provider whose store answers each request with the next of `answers`. */
	function setLines(lines: CartLineQuantity[], ...answers: unknown[]) {
		const shopify = createShopifyProvider({
			storeDomain: 'https://north-pier.myshopify.com/',
			accessToken: 'public-token',
			apiVersion: '2026-10',
			fetch: async () => Response.json(answers.shift()),
		});
		const [cookie] = cartCookieFor(cart.id, cartRequest('')).split(';') as [string];
		return applyCartAction(cartRequest(cookie), shopify, { intent: 'set-lines', lines });
	}

	it('refuses a line that left the cart and is sold out, without its variant id', async () => {
		const response = await setLines([{ variantId: secondVariant, quantity: 2 }], {
			data: { cart: cartOf(held!), variants: [{ id: secondVariant, availableForSale: false }] },
		});

		expect(response.status).toBe(409);
		expect(await response.json()).toEqual({ error: LINES_REFUSED });
	});

	it('names every line the store reduced', async () => {
		const both = [held!, second].map((line) => ({ ...line, quantity: 3 }));
		const response = await setLines(
			[
				{ variantId: heldVariant, quantity: 5 },
				{ variantId: secondVariant, quantity: 7 },
			],
			{
				data: {
					cart: cartOf(held!, second),
					variants: [heldVariant, secondVariant].map((id) => ({ id, availableForSale: true })),
				},
			},
			changed('update', both, [{ code: 'MERCHANDISE_NOT_ENOUGH_STOCK', message: 'Low.' }]),
		);

		const { cartUrl } = (await response.json()) as SavedLines;
		const query = new URL(cartUrl, 'https://shop.test').searchParams;
		expect(query.get('notice')).toBe('short');
		expect(query.getAll('line')).toEqual([heldVariant, secondVariant]);
		expect(query.getAll('wanted')).toEqual(['5', '7']);
		expect(query.getAll('held')).toEqual(['3', '3']);
	});

	it('says so when the store added the new lines and refused the rest', async () => {
		const response = await setLines(
			[
				{ variantId: secondVariant, quantity: 1 },
				{ variantId: heldVariant, quantity: 0 },
			],
			{ data: { cart: cartOf(held!), variants: [{ id: secondVariant, availableForSale: true }] } },
			changed('add', [held!, { ...second, quantity: 1 }]),
			{
				data: {
					remove: {
						cart: null,
						userErrors: [{ field: ['lineIds'], message: 'No line' }],
						warnings: [],
					},
				},
			},
			{ data: { cart: cartOf(held!, second) } },
		);

		expect(await response.json()).toMatchObject({ cartUrl: '/cart/?notice=incomplete' });
	});
});

describe('cart endpoint input and totals', () => {
	it('refuses a post that names two variants, since the product form posts one', () => {
		const parsed = cartActionSchema.safeParse({
			intent: 'add',
			variantId: [fieldShirtM, canvasTote],
			quantity: '1',
		});

		expect(parsed.error?.issues.map((issue) => issue.path)).toEqual([['variantId']]);
	});

	it('sends a post that fails the schema back to the cart with the invalid notice', () => {
		const response = redirectInvalidPost();

		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe('/cart/?notice=invalid');
	});

	it('has the schema name each invalid field', () => {
		const tooMany = cartActionSchema.safeParse({ intent: 'add', variantId: fieldShirtM, quantity: '500' });
		const noVariant = cartActionSchema.safeParse({ intent: 'add' });

		expect(tooMany.error?.issues.map((issue) => issue.path)).toEqual([['quantity']]);
		expect(noVariant.error?.issues.map((issue) => issue.path)).toEqual([['variantId']]);
	});

	it('reports the totals of the current cart', async () => {
		const added = await handleCartPost(formPost({ intent: 'add', variantId: fieldShirtM }), provider);

		const response = await handleCartGet(
			new Request('https://shop.test/api/cart', { headers: { cookie: cookieFrom(added) } }),
			provider,
		);

		expect(await response.json()).toEqual({ totalQuantity: 1, subtotal: '$68.00' });
		expect(response.headers.get('cache-control')).toBe('private, no-store');
	});

	it('reports an empty cart when there is no cookie', async () => {
		const response = await handleCartGet(new Request('https://shop.test/api/cart'), provider);

		expect(await response.json()).toEqual({ totalQuantity: 0, subtotal: null });
	});
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoProvider } from '@/lib/commerce/demo/demo-provider';
import type { Cart } from '@/lib/commerce/types';
import { resultSize } from './store-tool-support.server';
import { runStoreTool } from './store-tools.server';

const hashed = vi.hoisted(() => ({ calls: 0 }));

vi.mock('node:crypto', async (importOriginal) => {
	const original = await importOriginal<typeof import('node:crypto')>();
	return {
		...original,
		createHash: (...args: Parameters<typeof original.createHash>) => {
			hashed.calls += 1;
			return original.createHash(...args);
		},
	};
});

afterEach(() => {
	hashed.calls = 0;
});

/** A cart of `count` lines whose titles are long enough that a page result has to drop most of them. */
function longCart(count: number): Cart {
	return {
		id: 'gid://shopify/Cart/long',
		checkoutUrl: '/checkout',
		totalQuantity: count,
		subtotal: { amount: '10.00', currencyCode: 'USD' },
		lines: Array.from({ length: count }, (_, index) => ({
			id: `gid://shopify/CartLine/${'a'.repeat(40)}${index}`,
			quantity: 1,
			variantId: `gid://shopify/ProductVariant/${4470000000000 + index}`,
			variantTitle: `A variant title that is long ${index}`.repeat(4),
			productHandle: `product-${index}`,
			productTitle: `A product with a very long title ${index} `.repeat(8),
			unitPrice: { amount: '10.00', currencyCode: 'USD' },
			totalPrice: { amount: '10.00', currencyCode: 'USD' },
			image: null,
		})),
	};
}

describe('store tools: the cost of fitting a cart to a page result', () => {
	it('hashes the cart revision once, however many lines the result has to drop', async () => {
		const cart = longCart(200);
		const provider = { ...createDemoProvider(), getCart: async () => cart };

		const { result } = await runStoreTool(
			'get_cart',
			{},
			{ provider, origin: 'https://shop.test', surface: 'page', cartId: cart.id },
		);

		expect(resultSize(result)).toBeLessThanOrEqual(1500);
		expect(hashed.calls).toBe(1);
	});
});

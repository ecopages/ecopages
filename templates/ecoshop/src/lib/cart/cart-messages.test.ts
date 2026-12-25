import { describe, expect, it } from 'vitest';
import type { Cart } from '@/lib/commerce/types';
import {
	carryNotice,
	describeLine,
	describeShortage,
	noticeQuery,
	statusNotice,
	shortageNotice,
	shortageQuery,
} from './cart-messages';

const tote = 'gid://ecoshop/ProductVariant/canvas-tote';
const money = { amount: '36.00', currencyCode: 'USD' };

function cartWith(quantity: number, variantTitle = 'Default Title'): Cart {
	return {
		id: 'cart',
		checkoutUrl: '/checkout',
		totalQuantity: quantity,
		subtotal: money,
		lines: [
			{
				id: 'line',
				quantity,
				variantId: tote,
				variantTitle,
				productHandle: 'canvas-tote',
				productTitle: 'Canvas Tote',
				unitPrice: money,
				totalPrice: money,
				image: null,
			},
		],
	};
}

describe('cart messages', () => {
	it('words the invalid, refused and incomplete notices only for their own codes', () => {
		expect(statusNotice(Object.fromEntries(new URLSearchParams(noticeQuery('invalid'))))).toMatch(/not valid/u);
		expect(statusNotice(Object.fromEntries(new URLSearchParams(noticeQuery('refused'))))).toMatch(/sold out/u);
		expect(statusNotice({ notice: 'incomplete' })).toMatch(/refused the rest/u);
		expect(statusNotice({ notice: 'short' })).toBeNull();
		expect(statusNotice({})).toBeNull();
	});

	it('names a line by its product, and its variant unless it is the only one', () => {
		expect(describeLine({ productTitle: 'Canvas Tote', variantTitle: 'Default Title' })).toBe('Canvas Tote');
		expect(describeLine({ productTitle: 'Field Shirt', variantTitle: 'M' })).toBe('Field Shirt (M)');
	});

	it('says how many are in stock and how many were asked for', () => {
		expect(describeShortage('Canvas Tote', 2, 5)).toBe(
			'Canvas Tote: only 2 in stock, so the cart holds 2 instead of 5.',
		);
	});

	it('words the cart page notice from the cart, for a line that is short', () => {
		const query = Object.fromEntries(new URLSearchParams(shortageQuery([{ variantId: tote, wanted: 5, held: 3 }])));

		expect(shortageNotice(cartWith(3), query)).toBe(describeShortage('Canvas Tote', 3, 5));
		expect(shortageNotice(cartWith(5), query)).toBeNull();
		expect(shortageNotice(cartWith(1), query)).toBeNull();
		expect(shortageNotice(null, query)).toBeNull();
	});

	it('names every line that is short, each with the quantity asked for', () => {
		const cart = cartWith(3);
		const second = {
			...cart.lines[0]!,
			variantId: 'gid://ecoshop/ProductVariant/mug',
			productTitle: 'Mug',
		};

		const notice = shortageNotice(
			{ ...cart, lines: [...cart.lines, second] },
			{ notice: 'short', line: [second.variantId, tote], wanted: ['9', '5'], held: ['3', '3'] },
		);

		expect(notice).toBe(`${describeShortage('Canvas Tote', 3, 5)} ${describeShortage('Mug', 3, 9)}`);
	});

	it('says nothing for a link that names no short line or carries nonsense', () => {
		expect(shortageNotice(cartWith(3), { notice: 'refused', line: tote, wanted: '5', held: '3' })).toBeNull();
		expect(
			shortageNotice(cartWith(3), { notice: 'short', line: 'gid://other', wanted: '5', held: '3' }),
		).toBeNull();
		expect(shortageNotice(cartWith(3), { notice: 'short', line: tote, wanted: '5.5', held: '3' })).toBeNull();
		expect(shortageNotice(cartWith(3), { notice: 'short', line: tote, wanted: '500', held: '3' })).toBeNull();
		expect(shortageNotice(cartWith(3), { notice: 'short', line: tote, held: '3' })).toBeNull();
		expect(shortageNotice(cartWith(3), { notice: 'short', line: tote, wanted: '5' })).toBeNull();
	});
});

describe('carryNotice', () => {
	const mug = 'gid://ecoshop/ProductVariant/mug';
	const shirt = 'gid://ecoshop/ProductVariant/field-shirt-m';
	const short = (...lines: [variantId: string, wanted: number][]) =>
		shortageQuery(lines.map(([variantId, wanted]) => ({ variantId, wanted, held: 3 })));

	it.each([
		['keeps a shortage when another line changes', short([tote, 10]), [shirt], '', short([tote, 10])],
		['forgets a shortage when its own line changes', short([tote, 10]), [tote], '', ''],
		['names the lines of both changes', short([tote, 10]), [mug], short([mug, 9]), short([tote, 10], [mug, 9])],
		['takes the last quantity asked for', short([tote, 10]), [tote], short([tote, 5]), short([tote, 5])],
		['keeps another notice', noticeQuery('incomplete'), [shirt], short([shirt, 9]), noticeQuery('incomplete')],
		['takes another notice', short([tote, 10]), [shirt], noticeQuery('incomplete'), noticeQuery('incomplete')],
		['has nothing to say without a notice', '', [shirt], '', ''],
	])('%s', (_name, earlier, changed, latest, expected) => {
		expect(carryNotice(earlier, changed, latest)).toBe(expected);
	});
});

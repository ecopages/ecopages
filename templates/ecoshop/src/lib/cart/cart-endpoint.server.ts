import { z } from 'zod';
import { CartInputError } from '@/lib/commerce/errors';
import { formatMoney } from '@/lib/commerce/money';
import { type Cart, type CommerceProvider, MAX_LINE_QUANTITY } from '@/lib/commerce/types';
import { storePaths } from '@/lib/store-urls';
import { cartCookieFor, readCartId } from './cart-cookie';
import { describeLine, noticeQuery, shortageQuery } from './cart-messages';
import type { CartTotals } from './cart-events';

/**
 * The variant a form posted: one value. The product form posts the checked radio of its picker, or the hidden input
 * of a product with a single variant, never both, so a repeated key is refused.
 */
const variantIdField = z.string().min(1);

const lineQuantityField = z.coerce.number().int().min(0).max(MAX_LINE_QUANTITY);

/**
 * A cart change. A plain form posts `add`, which adds to the line, or `set`, which replaces its quantity, where `0`
 * removes it. The cart page's script posts `set-lines`, every changed line at once.
 */
export const cartActionSchema = z.discriminatedUnion('intent', [
	z.object({
		intent: z.literal('add'),
		variantId: variantIdField,
		quantity: z.coerce.number().int().min(1).max(MAX_LINE_QUANTITY).default(1),
	}),
	z.object({
		intent: z.literal('set'),
		variantId: variantIdField,
		quantity: lineQuantityField,
	}),
	z.object({
		intent: z.literal('set-lines'),
		lines: z.array(z.object({ variantId: variantIdField, quantity: lineQuantityField })).min(1),
	}),
]);

export type CartAction = z.output<typeof cartActionSchema>;

const totals = (cart: Cart | null): CartTotals => ({
	totalQuantity: cart?.totalQuantity ?? 0,
	subtotal: cart && cart.totalQuantity > 0 ? formatMoney(cart.subtotal) : null,
});

/**
 * The answer to a post that fails {@link cartActionSchema}: back to the cart with the `invalid` notice, so a form
 * without JavaScript shows a message instead of a JSON error.
 */
export function redirectInvalidPost(): Response {
	return new Response(null, { status: 303, headers: { Location: `${storePaths.cart()}?${noticeQuery('invalid')}` } });
}

/** What `set-lines` answers: the cart's totals, and the address of the cart page with the change's notice, if any. */
export type SavedLines = CartTotals & { cartUrl: string };

/** What `set-lines` answers with status 409 when the provider refuses a line, and so the whole change. */
export type RefusedLines = { error: string };

/** The provider's reason, with the title of a cart line in place of its variant id, which Shopify's reasons name. */
function describeRefusal(reason: string, cart: Cart | null): string {
	return reason.replace(/gid:\/\/\w+\/\w+\/[\w-]+/gu, (id) => {
		const line = cart?.lines.find((candidate) => candidate.variantId === id);
		return line ? describeLine(line) : id;
	});
}

/**
 * Applies a cart change the Endpoint already validated against {@link cartActionSchema}, and answers a form with a
 * 303 back to `/cart` and `set-lines` with {@link SavedLines} or {@link RefusedLines}.
 *
 * @remarks
 * Ecopages parses the form body after the route's middleware, so the origin check has already refused a post
 * from another site, and answers a change that fails the schema with {@link redirectInvalidPost} before this runs. The product form and
 * the agent tools add through `/api/agent-tools`, so this Endpoint serves the plain forms and the cart page.
 */
export async function handleCartPost(
	request: Request,
	provider: CommerceProvider,
	action: CartAction,
): Promise<Response> {
	const cartId = readCartId(request.headers);
	const headers = new Headers({ 'Cache-Control': 'no-store' });
	let cart: Cart | null;
	let query: string | undefined;
	try {
		cart =
			action.intent === 'add'
				? await provider.addToCart(cartId ? await provider.getCart(cartId) : null, [action])
				: await provider.setCartQuantities(cartId, action.intent === 'set' ? [action] : action.lines);
		headers.set('Set-Cookie', cartCookieFor(cart.id, request));
		const shortage = cart.messages?.find((message) => message.code === 'quantity_reduced');
		if (shortage?.variantId && shortage.wanted) query = shortageQuery(shortage.variantId, shortage.wanted);
	} catch (error) {
		if (!(error instanceof CartInputError)) throw error;
		cart = cartId ? await provider.getCart(cartId) : null;
		if (action.intent === 'set-lines') {
			const refusal = { error: describeRefusal(error.message, cart) } satisfies RefusedLines;
			return Response.json(refusal, { status: 409, headers });
		}
		query = noticeQuery('refused');
	}

	const cartUrl = query ? `${storePaths.cart()}?${query}` : storePaths.cart();
	if (action.intent === 'set-lines') {
		return Response.json({ ...totals(cart), cartUrl } satisfies SavedLines, { headers });
	}
	headers.set('Location', cartUrl);
	return new Response(null, { status: 303, headers });
}

/**
 * Answers the current cart's totals, for the cart count in the header.
 */
export async function handleCartGet(request: Request, provider: CommerceProvider): Promise<Response> {
	const cartId = readCartId(request.headers);
	const cart = cartId ? await provider.getCart(cartId) : null;
	return Response.json(totals(cart), { headers: { 'Cache-Control': 'private, no-store' } });
}

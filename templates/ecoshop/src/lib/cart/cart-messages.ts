import {
	type Cart,
	type CartLine,
	type CartMessage,
	DEFAULT_VARIANT_TITLE,
	MAX_LINE_QUANTITY,
} from '../commerce/types';

/**
 * A cart line as a sentence names it: the product, and the variant unless it is the only one.
 */
export function describeLine(line: Pick<CartLine, 'productTitle' | 'variantTitle'>): string {
	return line.variantTitle === DEFAULT_VARIANT_TITLE
		? line.productTitle
		: `${line.productTitle} (${line.variantTitle})`;
}

/**
 * The sentence that tells a shopper or an agent that a cart line holds fewer than the change asked for.
 *
 * @remarks
 * The Storefront API caps a quantity at the stock it has and reports it as a warning, not an error, so the change
 * succeeds with less than was asked. The provider words the message with it for the toast and the agent tools, and the
 * cart page words the same sentence from the cart it reads, so the shopper hears the same thing on every surface.
 */
export function describeShortage(title: string, available: number, wanted: number): string {
	return `${title}: only ${available} in stock, so the cart holds ${available} instead of ${wanted}.`;
}

/**
 * The codes the cart page reads from `?notice=` after a form post without JavaScript: `invalid` when the post failed
 * its schema, `refused` when the provider would not make the change, `incomplete` when it made only a part of it,
 * `short` when it left lines holding fewer than asked.
 */
export type CartNotice = 'invalid' | 'refused' | 'incomplete' | 'short';

const STATUS_NOTICES = {
	invalid: `That cart change was not valid. Choose a variant and a quantity from 1 to ${MAX_LINE_QUANTITY}.`,
	refused: 'That item could not be added. It may be sold out.',
	incomplete:
		'The new items were added, but the store refused the rest of the change. The cart shows what it holds now.',
} as const satisfies Partial<Record<CartNotice, string>>;

/**
 * The sentence the cart page shows for `?notice=`, or `null` for a code without one; `short`
 * words its own with {@link shortageNotice}.
 */
export function statusNotice(query: Record<string, unknown>): string | null {
	const code = query.notice;
	return typeof code === 'string' && Object.hasOwn(STATUS_NOTICES, code)
		? STATUS_NOTICES[code as keyof typeof STATUS_NOTICES]
		: null;
}

/**
 * What the cart page's script says when the store refuses a change.
 *
 * @remarks
 * The provider's own reason is for agents and names the lines by variant id. A refusal can follow a part of the change
 * that went through, so the sentence does not say that nothing was saved.
 */
export const LINES_REFUSED = 'Not every change was saved. Load the page again to see your cart.';

/**
 * The query the cart form's redirect carries for a notice.
 */
export function noticeQuery(notice: CartNotice): string {
	return new URLSearchParams({ notice }).toString();
}

/** A line that holds fewer than a change asked for: how many it asked for, and how many the store left in it. */
type Shortage = Required<Pick<CartMessage, 'variantId' | 'wanted' | 'held'>>;

/**
 * The query the cart form's redirect carries when a change left lines short, with each {@link Shortage}.
 */
export function shortageQuery(shortages: Pick<CartMessage, 'variantId' | 'wanted' | 'held'>[]): string {
	const query = new URLSearchParams({ notice: 'short' satisfies CartNotice });
	for (const { variantId, wanted, held } of shortages) {
		query.append('line', String(variantId));
		query.append('wanted', String(wanted));
		query.append('held', String(held));
	}
	return query.toString();
}

/** The shortages a query of the cart page names, by variant; none when its notice is another one. */
function shortagesOf(query: URLSearchParams): Map<string, Shortage> {
	if (!isShortage(query)) return new Map();
	const wanted = query.getAll('wanted');
	const held = query.getAll('held');
	return new Map(
		query
			.getAll('line')
			.map((variantId, index) => [
				variantId,
				{ variantId, wanted: Number(wanted[index]), held: Number(held[index]) },
			]),
	);
}

/** Whether a query of the cart page names lines that hold fewer than asked. */
export function isShortage(query: URLSearchParams): boolean {
	return query.get('notice') === ('short' satisfies CartNotice);
}

/**
 * The notice query for the cart page after several changes, so that a later change does not take away what an earlier
 * one has to say.
 *
 * @param earlier The query of the notice so far, or an empty string.
 * @param changed The variants set since. An earlier shortage of theirs no longer holds.
 * @param latest The query of the notice brought since, or an empty string.
 *
 * @remarks
 * Shortages add up. Any other notice speaks for the whole cart and goes before them, as in the answer of one change.
 */
export function carryNotice(earlier: string, changed: Iterable<string>, latest: string): string {
	const before = new URLSearchParams(earlier);
	const after = new URLSearchParams(latest);
	const other = [after, before].find((query) => query.has('notice') && !isShortage(query));
	if (other) return other.toString();
	const shortages = shortagesOf(before);
	for (const variantId of changed) shortages.delete(variantId);
	for (const [variantId, shortage] of shortagesOf(after)) shortages.set(variantId, shortage);
	return shortages.size > 0 ? shortageQuery([...shortages.values()]) : '';
}

/**
 * The shortage message for the cart page, one sentence for each line the query names, or `null` when it names none
 * that the cart still holds as the store left it.
 *
 * @remarks
 * The page words the message from the cart it reads, not from text in the URL, so a crafted link can only make it say
 * what the cart really holds. A line that holds another quantity than the store left was changed since, in another tab
 * or by an assistant, and what it holds is no longer the stock.
 */
export function shortageNotice(cart: Cart | null, query: Record<string, unknown>): string | null {
	const params = new URLSearchParams(
		Object.entries(query).flatMap(([name, value]) => [value].flat().map((entry) => [name, String(entry)])),
	);
	const shortages = shortagesOf(params);
	const sentences = (cart?.lines ?? []).flatMap((line) => {
		const { wanted = 0, held } = shortages.get(line.variantId) ?? {};
		return Number.isInteger(wanted) && wanted <= MAX_LINE_QUANTITY && line.quantity === held && held < wanted
			? [describeShortage(describeLine(line), held, wanted)]
			: [];
	});
	return sentences.length > 0 ? sentences.join(' ') : null;
}

import { createRouter } from '@ecopages/browser-router/client';
import { CART_CHANGE_EVENT, type CartTotals } from '../cart/cart-events';
import { productHandleFromPath, storePaths } from '../store-urls';
import type { AgentToolResponse, StoreToolResult } from './agent-tool-types';

/**
 * The cart totals as a toast describes them, such as "2 item(s) in your cart, $136.00".
 */
export function describeCartTotals(totals: CartTotals): string {
	return `${totals.totalQuantity} item(s) in your cart${totals.subtotal ? `, ${totals.subtotal}` : ''}`;
}

export interface AgentToolCallHooks {
	/** Runs after a call changed the shopper's cart, before the result is returned. */
	onCartChange?(totals: CartTotals, result: StoreToolResult): void;
	/**
	 * Called with the page a tool wants opened, before the result is returned. Return `true` when the host already
	 * shows it, such as a variant it selected in place, so no navigation follows.
	 */
	showsPage?(href: string): boolean;
}

/**
 * Runs a store tool for the host that owns it: on the server, on the shopper's own cart, then updates the page.
 *
 * @remarks
 * The order is fixed: the header count follows a cart change first, as WebMCP asks, then a tool that opens another
 * page, or changes the cart while the cart page is open, starts the navigation, and the result is returned last. No
 * timer defers the navigation: starting it only asks the browser router for the page, which loads it before it swaps
 * it in, so the result is on its way to the agent before the page changes. Radiant's `registerAgentTool` has no hook
 * that runs after a result is delivered, so the swap itself is not tied to that moment. The router opens a page of
 * this site, so the persisted hosts stay connected. A tool opens only pages of this site: `proceed_to_checkout` opens
 * the cart page, where the shopper presses Checkout, and never the provider's checkout, a full document load on
 * another origin. A server error rejects, which reaches the agent as a tool error; input the schema refuses comes
 * back as a result with `isError`, naming the field, and changes nothing.
 */
export async function callAgentTool(
	name: string,
	input: unknown,
	signal: AbortSignal | undefined,
	hooks: AgentToolCallHooks = {},
): Promise<StoreToolResult> {
	const product = productHandleFromPath(location.pathname);
	const url = `${storePaths.agentTool(name)}${product ? `?product=${encodeURIComponent(product)}` : ''}`;
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
		body: JSON.stringify(input ?? {}),
		signal,
	});
	if (!response.ok) throw new Error(`The store could not run ${name} (${response.status}).`);
	const { result, cart, navigateTo } = (await response.json()) as AgentToolResponse;

	if (cart) {
		window.dispatchEvent(new CustomEvent<CartTotals>(CART_CHANGE_EVENT, { detail: cart }));
		hooks.onCartChange?.(cart, result);
	}
	const refreshCart = Boolean(cart) && location.pathname === storePaths.cart();
	if (navigateTo) {
		if (!hooks.showsPage?.(navigateTo)) void createRouter().navigate(navigateTo);
	} else if (refreshCart) void createRouter().navigate(location.href, { replace: true });
	return result;
}

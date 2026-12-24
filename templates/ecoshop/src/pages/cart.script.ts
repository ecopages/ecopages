import { createRouter } from '@ecopages/browser-router/client';
import { getEcoNavigationRuntime } from '@ecopages/core/client';
import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { RadiantElement, customElement, onEvent } from '@ecopages/radiant';
import '@ecopages/radiant-ui/number-field';
import { toast } from '@ecopages/radiant-ui/toast';
import type { RefusedLines, SavedLines } from '../lib/cart/cart-endpoint.server';
import { CART_CHANGE_EVENT, type CartTotals } from '../lib/cart/cart-events';
import { storePaths } from '../lib/store-urls';

/** How long a quantity rests before it is saved, so a run of stepper presses sends one request. */
const SAVE_DELAY_MS = 400;

/**
 * Saves the cart page's lines as the shopper changes them.
 *
 * @remarks
 * The forms inside post to `/api/cart` and work without JavaScript, with their Update buttons. Once this element is
 * defined the stylesheet hides those buttons, and a change saves after a short rest. The page then loads again through
 * the router, so the lines, the subtotal and the notice of a reduced quantity follow the server's cart.
 *
 * A changed line stays in `unsaved` until the server answered for it, and every save sends all of them in one request:
 * the demo cart is its cookie, so of two requests at once the last answer would undo the other. They are also sent when
 * the page is replaced or left, and "Check out" waits for them. When a save brings a notice, the shopper stays on the
 * cart to read it. After a failed save the quantities stay on screen and go out with the next one.
 */
@customElement('cart-editor')
export class CartEditor extends RadiantElement {
	private readonly unsaved = new Map<string, number>();
	private timer: ReturnType<typeof setTimeout> | undefined;
	private saving: Promise<string | null> | undefined;
	private request = new AbortController();
	private refreshing = false;

	@onEvent({ selector: '.cart-line__form', type: 'change' })
	onQuantityChange(event: Event) {
		const form = (event.target as Element).closest('form')!;
		if (form.reportValidity()) this.addChange(form, SAVE_DELAY_MS);
	}

	@onEvent({ selector: 'form', type: 'submit' })
	onSubmit(event: SubmitEvent) {
		event.preventDefault();
		this.addChange(event.target as HTMLFormElement, 0);
	}

	/**
	 * @remarks
	 * The link has `data-eco-reload`, because the router would take the click of an internal checkout page before this
	 * listener sees it.
	 */
	@onEvent({ selector: '.cart__checkout', type: 'click' })
	async onCheckout(event: MouseEvent) {
		if (this.unsaved.size === 0) return;
		event.preventDefault();
		const { href } = (event.target as Element).closest('a')!;
		const cartUrl = await this.save();
		if (cartUrl === storePaths.cart()) location.assign(href);
		else if (cartUrl) await createRouter().navigate(cartUrl, { replace: true });
	}

	@onEvent({ window: true, type: 'pagehide' })
	onPageHide() {
		this.request.abort();
		this.request = new AbortController();
		if (this.unsaved.size > 0) void this.post();
	}

	override disconnectedCallback(): void {
		super.disconnectedCallback();
		void this.saveAndRefresh();
	}

	/** Takes the change a form holds, and stops a page load that would put the server's old quantity back. */
	private addChange(form: HTMLFormElement, delay: number): void {
		const fields = new FormData(form);
		this.unsaved.set(String(fields.get('variantId')), Number(fields.get('quantity')));
		if (this.refreshing) getEcoNavigationRuntime().cancelCurrentNavigationTransaction();
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.saveAndRefresh(), delay);
	}

	/**
	 * Saves every changed line, those changed meanwhile included.
	 *
	 * @returns The address of the cart page, with the notice a save brought, or `null` when nothing was saved.
	 */
	private save(): Promise<string | null> {
		this.setAttribute('aria-busy', 'true');
		this.saving ??= this.saveChanges().finally(() => {
			this.saving = undefined;
			this.removeAttribute('aria-busy');
		});
		return this.saving;
	}

	private async saveChanges(): Promise<string | null> {
		const { signal } = this.request;
		let cartUrl: string | null = null;
		while (this.unsaved.size > 0) {
			const sent = [...this.unsaved];
			const saved = await this.post(signal);
			clearTimeout(this.timer);
			if (!saved || 'error' in saved) {
				const reason = saved?.error ?? 'Try again.';
				if (!signal.aborted) toast.error(`Your quantities were not saved. ${reason}`);
				return null;
			}
			for (const [variantId, quantity] of sent) {
				if (this.unsaved.get(variantId) === quantity) this.unsaved.delete(variantId);
			}
			if (!cartUrl || saved.cartUrl !== storePaths.cart()) cartUrl = saved.cartUrl;
			window.dispatchEvent(new CustomEvent<CartTotals>(CART_CHANGE_EVENT, { detail: saved }));
		}
		return cartUrl;
	}

	/** Posts every unsaved line; one the store refuses refuses them all. `keepalive` lets the request finish when the shopper leaves the page. */
	private post(signal?: AbortSignal): Promise<SavedLines | RefusedLines | null> {
		const lines = Array.from(this.unsaved, ([variantId, quantity]) => ({ variantId, quantity }));
		return fetch(storePaths.cartApi, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ intent: 'set-lines', lines }),
			keepalive: true,
			signal,
		})
			.then((response) => (response.ok || response.status === 409 ? response.json() : null))
			.catch(() => null);
	}

	/** Saves, and loads the cart page again unless the shopper has moved on. */
	private async saveAndRefresh(): Promise<void> {
		const cartUrl = await this.save();
		if (!cartUrl || location.pathname !== storePaths.cart()) return;
		this.refreshing = true;
		await createRouter().navigate(cartUrl, { replace: true });
		this.refreshing = false;
	}
}

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'cart-editor': JsxCustomElementAttributes<CartEditor>;
	}
}

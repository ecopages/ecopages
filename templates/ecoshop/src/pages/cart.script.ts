import { createRouter } from '@ecopages/browser-router/client';
import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { RadiantElement, customElement, onEvent } from '@ecopages/radiant';
import '@ecopages/radiant-ui/number-field';
import { CART_CHANGE_EVENT, type CartTotals } from '../lib/cart/cart-events';
import { storePaths } from '../lib/store-urls';

/** How long the quantity rests before it is saved, so a run of stepper presses sends one request. */
const SAVE_DELAY_MS = 400;

/**
 * A cart line's quantity form, saved as the shopper changes the number.
 *
 * @remarks
 * The form inside posts to `/api/cart` and works without JavaScript, with its Update button. Once this element is
 * defined the stylesheet hides that button, and each change of the number posts the same form in the background
 * after a short rest. The page then loads again through the router, so the line total, the subtotal and a line set
 * to 0 follow the server's cart, and the header count follows the totals `/api/cart` answers. A failed request
 * still loads the page again, so the shopper sees the quantity the server kept.
 */
@customElement('cart-line-quantity')
export class CartLineQuantity extends RadiantElement {
	private timer: ReturnType<typeof setTimeout> | undefined;

	@onEvent({ selector: 'form', type: 'change' })
	onQuantityChange() {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.save(), SAVE_DELAY_MS);
	}

	@onEvent({ selector: 'form', type: 'submit' })
	onSubmit(event: SubmitEvent) {
		event.preventDefault();
		clearTimeout(this.timer);
		void this.save();
	}

	override disconnectedCallback(): void {
		clearTimeout(this.timer);
		super.disconnectedCallback();
	}

	private async save(): Promise<void> {
		const form = this.querySelector('form');
		if (!form?.reportValidity()) return;
		this.setAttribute('aria-busy', 'true');
		const totals = await this.post(form).catch(() => null);
		if (totals) window.dispatchEvent(new CustomEvent<CartTotals>(CART_CHANGE_EVENT, { detail: totals }));
		this.removeAttribute('aria-busy');
		await createRouter().navigate(location.href, { replace: true });
	}

	/** Posts the form as it is, then reads the cart's new totals. */
	private async post(form: HTMLFormElement): Promise<CartTotals | null> {
		await fetch(form.action, { method: 'POST', body: new FormData(form), redirect: 'manual' });
		const response = await fetch(storePaths.cartApi, { headers: { Accept: 'application/json' } });
		return response.ok ? ((await response.json()) as CartTotals) : null;
	}
}

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'cart-line-quantity': JsxCustomElementAttributes<CartLineQuantity>;
	}
}

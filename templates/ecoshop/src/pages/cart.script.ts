import { createRouter } from '@ecopages/browser-router/client';
import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { RadiantElement, customElement, onEvent } from '@ecopages/radiant';
import '@ecopages/radiant-ui/number-field';
import { CART_CHANGE_EVENT, type CartTotals } from '../lib/cart/cart-events';
import { storePaths } from '../lib/store-urls';

/** How long a quantity rests before it is saved, so a run of stepper presses sends one request. */
const SAVE_DELAY_MS = 400;

/**
 * Saves the cart page's line forms as the shopper changes them.
 *
 * @remarks
 * The forms inside post to `/api/cart` and work without JavaScript, with their Update buttons. Once this element is
 * defined the stylesheet hides those buttons, and each change of a number posts the same form in the background after
 * a short rest. The page then loads again through the router, at the address `/api/cart` redirects to, so the lines,
 * the subtotal and the notice of a reduced quantity follow the server's cart.
 *
 * No change is dropped: changed forms wait in `unsaved` and are posted one after the other. They are also posted when
 * the page is replaced or left before the rest is over, and "Check out" waits for them. When a save brings a notice,
 * the shopper stays on the cart to read it.
 */
@customElement('cart-editor')
export class CartEditor extends RadiantElement {
	private readonly unsaved = new Set<HTMLFormElement>();
	private timer: ReturnType<typeof setTimeout> | undefined;
	private saving: Promise<string | null> | undefined;

	@onEvent({ selector: '.cart-line__form', type: 'change' })
	onQuantityChange(event: Event) {
		const form = (event.target as Element).closest('form')!;
		this.unsaved.delete(form);
		if (!form.reportValidity()) return;
		this.unsaved.add(form);
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.saveAndRefresh(), SAVE_DELAY_MS);
	}

	@onEvent({ selector: 'form', type: 'submit' })
	onSubmit(event: SubmitEvent) {
		event.preventDefault();
		this.unsaved.add(event.target as HTMLFormElement);
		void this.saveAndRefresh();
	}

	/**
	 * @remarks
	 * The link has `data-eco-reload`, because the router would take the click of an internal checkout page before this
	 * listener sees it.
	 */
	@onEvent({ selector: '.cart__checkout', type: 'click' })
	onCheckout(event: MouseEvent) {
		if (this.unsaved.size === 0 && !this.saving) return;
		event.preventDefault();
		const { href } = (event.target as Element).closest('a')!;
		void this.save().then((cartUrl) => {
			if (cartUrl && !new URL(cartUrl).search) location.assign(href);
			else return this.refresh(cartUrl);
		});
	}

	@onEvent({ window: true, type: 'pagehide' })
	onPageHide() {
		for (const form of this.unsaved) void this.post(form);
		this.unsaved.clear();
	}

	override disconnectedCallback(): void {
		super.disconnectedCallback();
		if (this.unsaved.size > 0) void this.saveAndRefresh();
	}

	private async saveAndRefresh(): Promise<void> {
		await this.refresh(await this.save());
	}

	/**
	 * Posts every changed form, those changed meanwhile included.
	 *
	 * @returns The cart address the last post led to, with its notice, or `null` when a post failed.
	 */
	private save(): Promise<string | null> {
		clearTimeout(this.timer);
		this.saving ??= this.postUnsaved().finally(() => {
			this.saving = undefined;
		});
		return this.saving;
	}

	private async postUnsaved(): Promise<string | null> {
		this.setAttribute('aria-busy', 'true');
		let cartUrl: string | null = null;
		for (const form of this.unsaved) {
			this.unsaved.delete(form);
			const url = await this.post(form).catch(() => null);
			if (!url) {
				this.unsaved.clear();
				cartUrl = null;
			} else if (!cartUrl || new URL(url).search) {
				cartUrl = url;
			}
		}
		this.removeAttribute('aria-busy');
		return cartUrl;
	}

	/**
	 * Posts the form as it is and follows the redirect back to the cart.
	 *
	 * @remarks
	 * `keepalive` lets the request finish when the shopper leaves the page.
	 */
	private async post(form: HTMLFormElement): Promise<string | null> {
		const response = await fetch(form.action, { method: 'POST', body: new FormData(form), keepalive: true });
		return response.ok ? response.url : null;
	}

	/**
	 * Updates the header count, and loads the cart page again unless the shopper has moved on. After a failed save the
	 * page shows the quantities the server kept.
	 */
	private async refresh(cartUrl: string | null): Promise<void> {
		const response = await fetch(storePaths.cartApi, { headers: { Accept: 'application/json' } }).catch(() => null);
		if (response?.ok) {
			const detail = (await response.json()) as CartTotals;
			window.dispatchEvent(new CustomEvent<CartTotals>(CART_CHANGE_EVENT, { detail }));
		}
		const cartPage = new URL(cartUrl ?? storePaths.cart(), location.href);
		if (location.pathname !== cartPage.pathname) return;
		await createRouter().navigate(cartPage.href, { replace: true });
	}
}

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'cart-editor': JsxCustomElementAttributes<CartEditor>;
	}
}

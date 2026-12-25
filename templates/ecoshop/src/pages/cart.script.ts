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

/** How long a failure waits to be said. A page load cancels the save on its way too, and the shopper is then leaving. */
const FAILURE_DELAY_MS = 1_000;

/**
 * The changed lines the server has not answered for.
 *
 * @remarks
 * The state of a save belongs to the module, not to an element: the shopper can leave the cart page and return to a
 * new `<cart-editor>`, or close the tab on another page, while a save is on its way.
 */
const unsaved = new Map<string, number>();
let saving: Promise<string | null> | undefined;
let request = new AbortController();
/** The last request of a page that was left, which the browser may since have brought back. */
let leaving: Promise<unknown> | undefined;
/** Starts the next save, or says that the last one failed. */
let timer: ReturnType<typeof setTimeout> | undefined;
let refreshing = false;

/**
 * Saves every changed line, those changed meanwhile included.
 *
 * @returns The address of the cart page, with the notice a save brought, or `null` when nothing was saved.
 */
function save(): Promise<string | null> {
	saving ??= saveChanges().finally(() => {
		saving = undefined;
	});
	return saving;
}

async function saveChanges(): Promise<string | null> {
	let cartUrl: string | null = null;
	while (unsaved.size > 0) {
		const { signal } = request;
		await leaving;
		const sent = [...unsaved];
		const saved = await post(signal);
		if (signal.aborted) continue;
		clearTimeout(timer);
		if (!saved) {
			timer = setTimeout(() => toast.error('Your quantities were not saved. Try again.'), FAILURE_DELAY_MS);
			return null;
		}
		if ('error' in saved) {
			toast.error(saved.error);
			if (!document.querySelector('cart-editor')) unsaved.clear();
			return null;
		}
		for (const [variantId, quantity] of sent) {
			if (unsaved.get(variantId) === quantity) unsaved.delete(variantId);
		}
		if (!cartUrl || saved.cartUrl !== storePaths.cart()) cartUrl = saved.cartUrl;
		window.dispatchEvent(new CustomEvent<CartTotals>(CART_CHANGE_EVENT, { detail: saved }));
	}
	return cartUrl;
}

/**
 * Posts every unsaved line; one the store refuses refuses them all.
 *
 * @param signal Cancels a save the page still waits for. Without one the request is the last of the page, and
 * `keepalive` lets it finish after the shopper left. Never both: Chromium and WebKit go on with a `keepalive` request
 * that was aborted, and its late answer would put the older cart cookie back.
 */
function post(signal?: AbortSignal): Promise<SavedLines | RefusedLines | null> {
	const lines = Array.from(unsaved, ([variantId, quantity]) => ({ variantId, quantity }));
	return fetch(storePaths.cartApi, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ intent: 'set-lines', lines }),
		keepalive: signal === undefined,
		signal,
	})
		.then((response) => (response.ok || response.status === 409 ? response.json() : null))
		.catch(() => null);
}

/** Sends the unsaved lines and forgets them, since the browser can bring this page back after newer changes. */
window.addEventListener('pagehide', () => {
	request.abort();
	request = new AbortController();
	if (unsaved.size > 0) leaving = post();
	unsaved.clear();
	clearTimeout(timer);
});

/**
 * Saves the cart page's lines as the shopper changes them.
 *
 * @remarks
 * The forms inside post to `/api/cart` and work without JavaScript, with their Update buttons. Once this element is
 * defined the stylesheet hides those buttons, and a change saves after a short rest. The page then loads again through
 * the router, so the lines, the subtotal and the notice of a reduced quantity follow the server's cart.
 *
 * A changed line stays in `unsaved` until the server answered for it or the last request of the page took it, and every
 * save sends all of them in one request: the demo cart is its cookie, so of two requests at once the last answer would
 * undo the other. So one save runs at a time, and leaving the page cancels it and sends every line itself. The lines are
 * also sent when the page is replaced, and "Check out" waits for them. When a save brings a notice, the shopper stays on
 * the cart to read it.
 *
 * After a failed save the quantities stay on screen and go out with the next one, or when the shopper leaves the store
 * from any page. They then replace what an assistant set meanwhile: the cart change event does not say which lines
 * changed.
 */
@customElement('cart-editor')
export class CartEditor extends RadiantElement {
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
		if (unsaved.size === 0) return;
		event.preventDefault();
		const { href } = (event.target as Element).closest('a')!;
		const cartUrl = await this.save();
		if (cartUrl === storePaths.cart()) location.assign(href);
		else if (cartUrl) await createRouter().navigate(cartUrl, { replace: true });
	}

	override disconnectedCallback(): void {
		super.disconnectedCallback();
		void this.saveAndRefresh();
	}

	/** Takes the change a form holds, and stops a page load that would put the server's old quantity back. */
	private addChange(form: HTMLFormElement, delay: number): void {
		const fields = new FormData(form);
		unsaved.set(String(fields.get('variantId')), Number(fields.get('quantity')));
		if (refreshing) getEcoNavigationRuntime().cancelCurrentNavigationTransaction();
		clearTimeout(timer);
		timer = setTimeout(() => void this.saveAndRefresh(), delay);
	}

	/** Saves the changed lines, and marks the page busy meanwhile. */
	private async save(): Promise<string | null> {
		this.setAttribute('aria-busy', 'true');
		const cartUrl = await save();
		this.removeAttribute('aria-busy');
		return cartUrl;
	}

	/** Saves, and loads the cart page again, once for all who waited for the save, unless the shopper has moved on. */
	private async saveAndRefresh(): Promise<void> {
		const cartUrl = await this.save();
		if (!cartUrl || refreshing || location.pathname !== storePaths.cart()) return;
		refreshing = true;
		await createRouter()
			.navigate(cartUrl, { replace: true })
			.finally(() => {
				refreshing = false;
			});
	}
}

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'cart-editor': JsxCustomElementAttributes<CartEditor>;
	}
}

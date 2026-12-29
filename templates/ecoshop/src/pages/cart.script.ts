import { createRouter } from '@ecopages/browser-router/client';
import { getEcoNavigationRuntime } from '@ecopages/core/client';
import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { RadiantElement, customElement, onEvent } from '@ecopages/radiant';
import '@ecopages/radiant-ui/number-field';
import { toast } from '@ecopages/radiant-ui/toast';
import type { RefusedLines, SavedLines } from '../lib/cart/cart-endpoint.server';
import { CART_CHANGE_EVENT, type CartTotals } from '../lib/cart/cart-events';
import { carryNotice, isShortage } from '../lib/cart/cart-messages';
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
let saving: Promise<boolean> | undefined;
let request = new AbortController();
/** The last request of a page that was left, which the browser may since have brought back. */
let leaving: Promise<unknown> | undefined;
/** Starts the next save, or says that the last one failed. */
let timer: ReturnType<typeof setTimeout> | undefined;
let refreshing = false;
/** The query of the notice that saves brought and no page has shown. */
let unread = '';
/** The variants set since the cart page loaded: a shortage of theirs that the page shows no longer holds. */
const changedSinceLoad = new Set<string>();

function forgetNotice(): void {
	unread = '';
	changedSinceLoad.clear();
}

/** The cart page, with the shortages it shows that still hold and the notice nobody has read. */
function cartUrl(): string {
	const shown = isShortage(new URLSearchParams(location.search)) ? location.search : '';
	const notice = carryNotice(shown, changedSinceLoad, unread);
	return notice ? `${storePaths.cart()}?${notice}` : storePaths.cart();
}

/**
 * Saves every changed line, those changed meanwhile included.
 *
 * @returns Whether the store took a change and none failed.
 */
function save(): Promise<boolean> {
	saving ??= saveChanges().finally(() => {
		saving = undefined;
	});
	return saving;
}

async function saveChanges(): Promise<boolean> {
	let changed = false;
	while (unsaved.size > 0) {
		const { signal } = request;
		await leaving;
		const sent = [...unsaved];
		const saved = await post(signal);
		if (signal.aborted) continue;
		clearTimeout(timer);
		if (!saved) {
			timer = setTimeout(() => toast.error('Your quantities were not saved. Try again.'), FAILURE_DELAY_MS);
			return false;
		}
		if ('error' in saved) {
			toast.error(saved.error);
			if (!document.querySelector('cart-editor')) unsaved.clear();
			return false;
		}
		for (const [variantId, quantity] of sent) {
			if (unsaved.get(variantId) === quantity) unsaved.delete(variantId);
		}
		changed = true;
		const brought = new URL(saved.cartUrl, location.href).search;
		const variantIds = sent.map(([variantId]) => variantId);
		for (const variantId of variantIds) changedSinceLoad.add(variantId);
		unread = carryNotice(unread, variantIds, brought);
		window.dispatchEvent(new CustomEvent<CartTotals>(CART_CHANGE_EVENT, { detail: saved }));
	}
	return changed;
}

/**
 * Posts every unsaved line; one the store refuses refuses them all.
 *
 * @param signal Cancels a save the page still waits for. Without one the request is the last of the page, and
 * `keepalive` lets it finish after the shopper left. Never both: Chromium and WebKit go on with a `keepalive` request
 * that was aborted. The answer of a cancelled save can still arrive after the last one's, so the last says `leaving`,
 * and the store keeps its cart apart from the older one.
 */
function post(signal?: AbortSignal): Promise<SavedLines | RefusedLines | null> {
	const leaving = signal === undefined;
	const lines = Array.from(unsaved, ([variantId, quantity]) => ({ variantId, quantity }));
	return fetch(storePaths.cartApi, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ intent: 'set-lines', lines, leaving }),
		keepalive: leaving,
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
	forgetNotice();
});

/**
 * Saves the cart page's lines as the shopper changes them.
 *
 * @remarks
 * The forms inside post to `/api/cart` and work without JavaScript, with their Update buttons. Once this element is
 * defined the stylesheet hides those buttons, and a change saves after a short rest. The page then loads again through
 * the router, so the lines, the subtotal and the notice of a reduced quantity follow the server's cart.
 *
 * A changed line stays in `unsaved` until the server answered for it or the last request of the page took it, and
 * every save sends all of them in one request: the demo cart is its cookie, so of two requests at once the last answer
 * would undo the other. So one save runs at a time, and leaving the page cancels it and sends every line itself, for a
 * cookie of its own. The lines are also sent when the page is replaced, and "Check out" waits for them. When a save
 * brings a notice, the shopper stays on the cart to read it. A notice of a reduced quantity stays on the page until
 * that line changes again: the change of another line stops the page load that would show it, or loads the page once
 * more, and the shopper has not read it.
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
		if (!(await this.save())) return;
		if (unread) await this.refresh();
		else location.assign(href);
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
	private async save(): Promise<boolean> {
		this.setAttribute('aria-busy', 'true');
		const changed = await save();
		this.removeAttribute('aria-busy');
		return changed;
	}

	/** Saves, and loads the cart page again, once for all who waited for the save, unless the shopper has moved on. */
	private async saveAndRefresh(): Promise<void> {
		if (!(await this.save())) return;
		if (location.pathname === storePaths.cart()) await this.refresh();
		else forgetNotice();
	}

	/** Loads the cart page again, with the notice, which is kept for the next load when a change stops this one. */
	private async refresh(): Promise<void> {
		if (refreshing) return;
		refreshing = true;
		const url = cartUrl();
		await createRouter()
			.navigate(url, { replace: true })
			.finally(() => {
				refreshing = false;
			});
		if (`${location.pathname}${location.search}` === url) forgetNotice();
	}
}

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'cart-editor': JsxCustomElementAttributes<CartEditor>;
	}
}

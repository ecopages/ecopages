import '@ecopages/radiant-ui/dialog';
import '@ecopages/radiant-ui/number-field';
import { RadiantElement, bindTo, customElement, onEvent, state } from '@ecopages/radiant';
import { toast } from '@ecopages/radiant-ui/toast';
import { agentTool } from '@ecopages/radiant/decorators/agent-tool';
import type { AgentToolExecuteOptions } from '@ecopages/radiant/helpers/register-agent-tool';
import {
	CART_CHANGE_EVENT,
	OPEN_CART_EVENT,
	dispatchCartChange,
	type CartChangeDetail,
} from '@/lib/storefront/cart-events';
import type { CartJson } from '@/lib/storefront/json';
import { LineChanges } from '@/lib/browser/line-changes';
import { isStoreError, postCartChange, type StoreError } from '@/lib/browser/store-api';
import { getCart, readToolInput } from '@/lib/webmcp/catalog-tools';
import { openCartTool } from '@/lib/webmcp/definitions';
import './cart-lines.script';

/**
 * `<cart-drawer>`: the cart in a `RuiDialog`, opened from the header cart link.
 *
 * @remarks
 * The layout marks it `data-eco-persist`, so it lives across client navigations. It fetches the cart when it
 * opens and after each change it sends; without JavaScript the header link opens `/order` instead.
 */
@customElement('cart-drawer')
export class CartDrawerElement extends RadiantElement {
	@state
	@bindTo<boolean>({ selector: 'rui-dialog', prop: 'open' })
	protected open = false;

	@state
	@bindTo<CartJson | null>({ selector: 'cart-lines', prop: 'cart' })
	protected cart: CartJson | null = null;

	private readonly lineChanges = new LineChanges((variantId, quantity) => this.sendLineChange(variantId, quantity));

	/** Opens the drawer and resolves once it shows the current cart. */
	async show(signal?: AbortSignal): Promise<CartJson | StoreError> {
		this.open = true;
		const cart = await getCart({}, { signal });
		if (!isStoreError(cart)) this.cart = cart;
		return cart;
	}

	@onEvent({ window: true, type: OPEN_CART_EVENT })
	onOpenRequest(): void {
		void this.show();
	}

	@onEvent({ selector: 'rui-dialog', type: 'rui-close' })
	onClose(): void {
		this.open = false;
	}

	/**
	 * Closes the drawer when a link inside it is followed in this tab.
	 *
	 * @remarks
	 * The drawer is `data-eco-persist`, so a client navigation keeps it, open, on the next page. A modified or
	 * non-primary click opens elsewhere and leaves this tab as it is.
	 */
	@onEvent({ selector: 'a[href]', type: 'click' })
	onLinkClick(event: MouseEvent): void {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
		this.open = false;
	}

	@onEvent({ window: true, type: CART_CHANGE_EVENT })
	onCartChange(event: CustomEvent<CartChangeDetail>): void {
		if ('cart' in event.detail) this.cart = event.detail.cart;
	}

	@onEvent({ selector: 'rui-number-field', type: 'change' })
	onQuantityChange(event: Event): void {
		const field = event.target instanceof Element ? event.target.closest('rui-number-field') : null;
		const input = field?.querySelector<HTMLInputElement>('input');
		const quantity = Number(input?.value);
		const variantId = field?.getAttribute('data-variant-id');
		if (variantId && quantity >= 1) this.lineChanges.sendAfterRest(variantId, quantity);
	}

	@onEvent({ selector: '[data-remove]', type: 'click' })
	onRemove(event: Event): void {
		const button = event.target instanceof Element ? event.target.closest('[data-remove]') : null;
		const variantId = button?.getAttribute('data-remove');
		if (variantId) void this.lineChanges.sendNow(variantId, 0);
	}

	/**
	 * @remarks
	 * A refused or failed change shows the reason and puts the server's cart back on screen, so the drawer never
	 * shows a quantity the store did not save.
	 */
	private async sendLineChange(variantId: string, quantity: number): Promise<void> {
		const result = await postCartChange('/cart/update', { variantId, quantity });
		if (isStoreError(result)) toast.error(result.error);
		const cart = isStoreError(result) ? await getCart({}) : result;
		if (!isStoreError(cart)) dispatchCartChange({ cart });
	}

	@agentTool(openCartTool)
	openCartTool(input: unknown, { signal }: AgentToolExecuteOptions) {
		const values = readToolInput(openCartTool, input);
		return isStoreError(values) ? values : this.show(signal);
	}
}

declare global {
	interface HTMLElementTagNameMap {
		'cart-drawer': CartDrawerElement;
	}
}

import '@ecopages/radiant-ui/number-field';
import { RadiantElement, customElement, onEvent } from '@ecopages/radiant';
import { agentTool } from '@ecopages/radiant/decorators/agent-tool';
import type { AgentToolExecuteOptions } from '@ecopages/radiant/helpers/register-agent-tool';
import { toast } from '@ecopages/radiant-ui/toast';
import { reloadCurrentPage } from '@/lib/browser/navigation';
import { CART_CHANGE_EVENT, dispatchCartChange, type CartChangeDetail } from '@/lib/storefront/cart-events';
import type { CartJson } from '@/lib/storefront/json';
import { LineChanges } from '@/lib/browser/line-changes';
import { isStoreError, postCartChange, type StoreError } from '@/lib/browser/store-api';
import { readToolInput } from '@/lib/webmcp/catalog-tools';
import { removeCartLineTool, updateCartLineTool } from '@/lib/webmcp/definitions';

function readLineForm(form: HTMLFormElement): { variantId: string; quantity: number } {
	const data = new FormData(form);
	return { variantId: String(data.get('variantId')), quantity: Number(data.get('quantity')) };
}

/**
 * `<order-lines>`: the order page's lines, and the agent tools that change them.
 *
 * @remarks
 * Each line is a plain form posting to `/cart/update`, which works without JavaScript. With it, a quantity saves
 * once the field rests for a moment, so a run of stepper presses sends one change, and Remove and Enter post
 * in place. The tools post the same change. Each renders the page again from the server, so the totals on screen,
 * and what a tool returns, are the cart the store holds.
 */
@customElement('order-lines')
export class OrderLinesElement extends RadiantElement {
	private readonly lineChanges = new LineChanges((variantId, quantity) => this.sendLineChange(variantId, quantity));

	/** The latest render of the page, which a tool waits for before it answers. */
	private rendered: Promise<void> = Promise.resolve();

	@onEvent({ selector: 'rui-number-field', type: 'change' })
	onQuantityChange(event: Event): void {
		const form = event.target instanceof Element ? event.target.closest('form') : null;
		if (!form?.reportValidity()) return;
		const { variantId, quantity } = readLineForm(form);
		this.lineChanges.sendAfterRest(variantId, quantity);
	}

	@onEvent({ selector: 'form', type: 'submit' })
	onSubmit(event: SubmitEvent): void {
		const form = event.target;
		if (!(form instanceof HTMLFormElement)) return;
		event.preventDefault();
		const { variantId, quantity } = readLineForm(form);
		void this.lineChanges.sendNow(variantId, quantity);
	}

	/** Renders the page again after any cart change, those made in the cart drawer over this page included. */
	@onEvent({ window: true, type: CART_CHANGE_EVENT })
	onCartChange(event: CustomEvent<CartChangeDetail>): void {
		if ('cart' in event.detail) this.rendered = reloadCurrentPage();
	}

	private async sendLineChange(variantId: string, quantity: number): Promise<void> {
		const result = await this.setQuantity(variantId, quantity);
		if (isStoreError(result)) {
			toast.error(result.error);
			await reloadCurrentPage();
		}
	}

	async setQuantity(variantId: string, quantity: number, signal?: AbortSignal): Promise<CartJson | StoreError> {
		const result = await postCartChange('/cart/update', { variantId, quantity }, { signal });
		if (isStoreError(result)) return result;
		dispatchCartChange({ cart: result });
		await this.rendered;
		return result;
	}

	@agentTool(updateCartLineTool)
	updateCartLineTool(input: unknown, { signal }: AgentToolExecuteOptions) {
		const values = readToolInput(updateCartLineTool, input);
		return isStoreError(values) ? values : this.setQuantity(values.variantId, values.quantity, signal);
	}

	@agentTool(removeCartLineTool)
	removeCartLineTool(input: unknown, { signal }: AgentToolExecuteOptions) {
		const values = readToolInput(removeCartLineTool, input);
		return isStoreError(values) ? values : this.setQuantity(values.variantId, 0, signal);
	}
}

declare global {
	interface HTMLElementTagNameMap {
		'order-lines': OrderLinesElement;
	}
}

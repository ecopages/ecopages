import type { CartJson } from '@/lib/storefront/json';
import { isStoreError, type StoreError } from './store-api';

/** How long a quantity rests before it is sent, so a run of stepper presses sends one change. */
const REST_MS = 400;

export type LineChangesDeps = {
	send: (variantId: string, quantity: number, signal?: AbortSignal) => Promise<CartJson | StoreError>;
	/** Shows the store's cart. */
	show: (result: CartJson | StoreError) => Promise<void> | void;
	/** Tells the visitor why a change was not saved. */
	refuse: (reason: string) => void;
};

/**
 * Sends the quantity changes of a cart's lines, one at a time and in the order the visitor made them.
 *
 * @remarks
 * Each line rests on its own timer, so a change of one line never drops the change of another. A change waits for the
 * answer to the one before it, because two in flight could reach the store in either order. The store's cart is shown
 * only when no change waits: it does not hold the waiting ones, so it would take their quantities off the screen.
 */
export class LineChanges {
	private readonly resting = new Map<string, ReturnType<typeof setTimeout>>();
	private last: Promise<unknown> = Promise.resolve();
	private unanswered = 0;

	constructor(private readonly deps: LineChangesDeps) {}

	/** Saves the change once the line has rested. */
	saveAfterRest(variantId: string, quantity: number): void {
		clearTimeout(this.resting.get(variantId));
		this.resting.set(
			variantId,
			setTimeout(() => void this.save(variantId, quantity), REST_MS),
		);
	}

	/** Sends the visitor's change, and says so when the store refuses it. */
	async save(variantId: string, quantity: number): Promise<void> {
		const result = await this.send(variantId, quantity);
		if (isStoreError(result)) this.deps.refuse(result.error);
	}

	/** Sends the change behind the ones already sent, in place of one of the same line that still rests. */
	async send(variantId: string, quantity: number, signal?: AbortSignal): Promise<CartJson | StoreError> {
		clearTimeout(this.resting.get(variantId));
		this.resting.delete(variantId);
		this.unanswered += 1;
		const answer = this.last.then(() => this.deps.send(variantId, quantity, signal));
		this.last = answer;
		const result = await answer;
		this.unanswered -= 1;
		if (this.unanswered === 0 && this.resting.size === 0) await this.deps.show(result);
		return result;
	}
}

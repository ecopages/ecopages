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

type Answer = CartJson | StoreError;

/** A change that waits for the answer to the ones before it. */
type WaitingChange = {
	quantity: number;
	signal?: AbortSignal;
	/** Sends the change, unless it is sent already, and returns the store's answer. */
	start: () => Promise<Answer>;
	/** The answer once the change had its turn. */
	answer: Promise<Answer>;
};

/**
 * Sends the quantity changes of a cart's lines, one at a time and in the order the visitor made them.
 *
 * @remarks
 * Each line rests on its own timer, so a change of one line never drops the change of another. A change waits for the
 * answer to the one before it, because two in flight could reach the store in either order; a newer change of a line
 * that waits takes its place. The store's cart is shown only when no change waits: it does not hold the waiting ones,
 * so it would take their quantities off the screen.
 */
export class LineChanges {
	private readonly resting = new Map<string, { quantity: number; timer: ReturnType<typeof setTimeout> }>();
	private readonly waiting = new Map<string, WaitingChange>();
	private last: Promise<unknown> = Promise.resolve();
	private unanswered = 0;

	constructor(private readonly deps: LineChangesDeps) {}

	/** Saves the change once the line has rested. */
	saveAfterRest(variantId: string, quantity: number): void {
		clearTimeout(this.resting.get(variantId)?.timer);
		const timer = setTimeout(() => void this.save(variantId, quantity), REST_MS);
		this.resting.set(variantId, { quantity, timer });
	}

	/** Sends the visitor's change, and says so when the store refuses it. */
	async save(variantId: string, quantity: number): Promise<void> {
		const result = await this.send(variantId, quantity);
		if (isStoreError(result)) this.deps.refuse(result.error);
	}

	/** Sends the change behind the ones already sent, in place of one of the same line that still rests or waits. */
	async send(variantId: string, quantity: number, signal?: AbortSignal): Promise<Answer> {
		clearTimeout(this.resting.get(variantId)?.timer);
		this.resting.delete(variantId);
		this.unanswered += 1;
		const change = this.waiting.get(variantId) ?? this.queue(variantId);
		change.quantity = quantity;
		change.signal = signal;
		const result = await change.answer;
		this.unanswered -= 1;
		if (this.unanswered === 0 && this.resting.size === 0) await this.deps.show(result);
		return result;
	}

	/**
	 * Sends every change that still rests or waits, without waiting for an answer.
	 *
	 * @remarks
	 * For a visitor who leaves the page, whose timers and promises end with it. Each line has one change here, so these
	 * can reach the store in any order. A request of the same line that is already on its way can still arrive after
	 * them, and its older quantity then stays.
	 */
	sendNow(): void {
		for (const [variantId, { quantity }] of this.resting) void this.save(variantId, quantity);
		for (const change of this.waiting.values()) void change.start();
	}

	private queue(variantId: string): WaitingChange {
		let sent: Promise<Answer> | undefined;
		const start = () => {
			if (!sent) {
				this.waiting.delete(variantId);
				sent = this.deps.send(variantId, change.quantity, change.signal);
			}
			return sent;
		};
		const change: WaitingChange = { quantity: 0, start, answer: this.last.then(start) };
		this.waiting.set(variantId, change);
		this.last = change.answer;
		return change;
	}
}

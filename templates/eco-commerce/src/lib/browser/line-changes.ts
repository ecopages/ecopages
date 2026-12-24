/** How long a quantity rests before it is sent, so a run of stepper presses sends one change. */
const REST_MS = 400;

type SendLineChange = (variantId: string, quantity: number) => Promise<void>;

/**
 * Sends the quantity changes of a cart's lines, one at a time and in the order the visitor made them.
 *
 * @remarks
 * Each line rests on its own timer, so a change of one line never drops the change of another made a moment earlier.
 * Two changes in flight at once could reach the store in either order, and so could their answers; waiting for each
 * answer makes the last one shown the cart the store holds.
 */
export class LineChanges {
	private readonly resting = new Map<string, ReturnType<typeof setTimeout>>();
	private sent: Promise<void> = Promise.resolve();

	constructor(private readonly send: SendLineChange) {}

	/** Sends the change once the line has rested. */
	sendAfterRest(variantId: string, quantity: number): void {
		clearTimeout(this.resting.get(variantId));
		this.resting.set(
			variantId,
			setTimeout(() => void this.sendNow(variantId, quantity), REST_MS),
		);
	}

	/** Sends the change behind the ones already sent, in place of one of the same line that still rests. */
	sendNow(variantId: string, quantity: number): Promise<void> {
		clearTimeout(this.resting.get(variantId));
		this.resting.delete(variantId);
		this.sent = this.sent.then(() => this.send(variantId, quantity));
		return this.sent;
	}
}

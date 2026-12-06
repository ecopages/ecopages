/** The number of the last batch of HMR events the server numbered. */
let lastBatch = 0;

/**
 * Takes the number of a new batch of HMR events, higher than every earlier one.
 *
 * @internal
 *
 * @remarks
 * `HmrManager` numbers the events of one batch of file changes with one number, and the client bridge numbers an
 * `update` a Processor sends on its own with a new one, so the browser can tell batches apart; see
 * `ClientBridgeEvent.batch`. Module state: the numbers only need to grow, so every app in the process shares them.
 */
export function nextHmrBatch(): number {
	lastBatch += 1;
	return lastBatch;
}

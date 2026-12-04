/**
 * The number of the newest batch of HMR events the page received, `0` before the first.
 *
 * @remarks
 * Module state, which the HMR client and every browser module load once from the vendor graph. The server marks
 * the results of a whole batch dirty before it sends any of its events, so every update of one batch sees the same
 * server state, and a later batch a newer one.
 */
let latestBatch = 0;

/**
 * Records `batch`, the number the server stamped on an event, when it is newer than the one recorded.
 *
 * @internal
 */
export function recordHmrUpdateBatch(batch: number): void {
	if (batch > latestBatch) latestBatch = batch;
}

/**
 * Returns the number of the newest batch of HMR events the page received, `0` before the first.
 *
 * @internal
 *
 * @remarks
 * A browser module that refetches the page after an update keys the refetch by it: updates of one batch can share
 * one, and an update of a later batch needs a new one.
 */
export function getHmrUpdateBatch(): number {
	return latestBatch;
}

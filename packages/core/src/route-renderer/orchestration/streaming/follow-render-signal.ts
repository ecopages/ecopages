import type { RenderDelivery } from '../../../types/streamed-render.ts';

export type FollowedRenderSignal = {
	signal: AbortSignal;
	/** Aborts the signal for a reason of the render's own. */
	abort: (reason: unknown) => void;
	/** Stops following. Call it when the render has ended. */
	stop: () => void;
};

/**
 * Returns a signal for one render that aborts when the client leaves or the signal of `delivery` does, with the same
 * reason.
 *
 * @remarks
 * Reading {@link RenderDelivery.signal} starts core's time limit, so it is read only once the render has waited a task,
 * and the client is followed from the start. A render that needs no waiting therefore starts no limit, and one that
 * starts after the limit, such as a Layout around a slow Page, still returns what is ready.
 *
 * @param delivery - Missing for a render outside a route, whose signal only {@link FollowedRenderSignal.abort} aborts.
 */
export function followRenderSignal(
	delivery: Pick<RenderDelivery, 'signal' | 'clientSignal'> | undefined,
): FollowedRenderSignal {
	const controller = new AbortController();
	const stopped = new AbortController();
	const follow = (source: AbortSignal | undefined) => {
		if (source?.aborted) controller.abort(source.reason);
		else source?.addEventListener('abort', () => controller.abort(source.reason), { signal: stopped.signal });
	};
	follow(delivery?.clientSignal);
	const task = delivery && setImmediate(() => follow(delivery.signal));
	return {
		signal: controller.signal,
		abort: (reason) => controller.abort(reason),
		stop: () => {
			clearImmediate(task);
			stopped.abort();
		},
	};
}

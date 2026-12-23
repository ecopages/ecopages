import type { RenderDelivery } from '@ecopages/core/integration';

export type DeliveryWatch = {
	/** Aborts Solid's render, with the reason core gave. */
	signal: AbortSignal;
	stop: () => void;
};

/**
 * Watches for what ends a render early: the time limit, or the visitor leaving.
 *
 * @remarks
 * Reading `delivery.signal` starts the time limit, so it is read only once Solid has to wait. The visitor is
 * watched from the start.
 */
export function watchDelivery(delivery: RenderDelivery | undefined): DeliveryWatch {
	const controller = new AbortController();
	const { signal } = controller;
	if (!delivery) return { signal, stop: () => {} };
	const stopped = new AbortController();
	const follow = (source: AbortSignal | undefined) => {
		if (!source) return;
		if (source.aborted) controller.abort(source.reason);
		else source.addEventListener('abort', () => controller.abort(source.reason), { signal: stopped.signal });
	};
	follow(delivery.clientSignal);
	const waiting = setTimeout(() => follow(delivery.signal));
	return {
		signal,
		stop: () => {
			clearTimeout(waiting);
			stopped.abort();
		},
	};
}

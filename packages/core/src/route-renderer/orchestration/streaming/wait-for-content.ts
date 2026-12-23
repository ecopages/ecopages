import { isThenable } from '../../../eco/component-render-output.ts';
import type { RenderDelivery } from '../../../types/streamed-render.ts';

/**
 * Waits for content outside every boundary, no longer than {@link RenderDelivery.signal} allows.
 *
 * @remarks
 * For an Integration that cannot send a fallback in place of late content: the render fails, as the content outside
 * every boundary does in the others. The signal is read after one task, since reading it starts the time limit, and a
 * render that starts after the limit, such as a Layout around a slow Page, must still return what needs no waiting.
 * Content that settles after the abort is ignored, also when it rejects.
 *
 * @throws The reason of the abort.
 */
export async function waitForContent<T>(
	content: T | PromiseLike<T>,
	delivery: Pick<RenderDelivery, 'signal'> | undefined,
): Promise<T> {
	if (!delivery || !isThenable(content)) return content;

	const aborted = Promise.withResolvers<never>();
	let signal: AbortSignal | undefined;
	const abort = () => aborted.reject(signal?.reason);
	const task = setImmediate(() => {
		signal = delivery.signal;
		if (signal.aborted) abort();
		else signal.addEventListener('abort', abort, { once: true });
	});

	try {
		return await Promise.race([content, aborted.promise]);
	} finally {
		clearImmediate(task);
		signal?.removeEventListener('abort', abort);
	}
}

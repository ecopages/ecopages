import { isThenable } from '../../../eco/component-render-output.ts';
import type { RenderDelivery } from '../../../types/streamed-render.ts';
import { followRenderSignal } from './follow-render-signal.ts';

/**
 * Waits for content outside every boundary, no longer than {@link followRenderSignal} allows.
 *
 * @remarks
 * For an Integration that cannot send a fallback in place of late content: the render fails, as the content outside
 * every boundary does in the others. Content that settles after the abort is ignored, also when it rejects.
 *
 * @throws The reason of the abort.
 */
export async function waitForContent<T>(
	content: T | PromiseLike<T>,
	delivery: Pick<RenderDelivery, 'signal' | 'clientSignal'> | undefined,
): Promise<T> {
	if (!delivery || !isThenable(content)) return content;

	const aborted = Promise.withResolvers<never>();
	const { signal, stop } = followRenderSignal(delivery);
	const abort = () => aborted.reject(signal.reason);
	if (signal.aborted) abort();
	else signal.addEventListener('abort', abort, { once: true });

	try {
		return await Promise.race([content, aborted.promise]);
	} finally {
		stop();
	}
}

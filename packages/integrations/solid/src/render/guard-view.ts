import { resolveSSRNode } from '@solidjs/web';
import { NotReadyError } from 'solid-js';
import type { SolidView } from './finished-render.ts';

/**
 * A view whose first pass never throws into Solid's stream renderer.
 *
 * @remarks
 * When it does, `renderToStream` throws and leaves the `<Loading>` content that already waits running. That content
 * then rejects with nobody to listen, which ends a Node process. So the whole pass, with the functions the view
 * returns, runs here. `onFailure` gets the error at once. `end`, which aborts the render's signal, gets it only when
 * the running pass is over.
 */
export function guardView(
	view: () => unknown,
	onFailure: (error: unknown) => void,
	end: (reason: unknown) => void,
): SolidView {
	return (() => {
		try {
			return resolveSSRNode(view() as Parameters<typeof resolveSSRNode>[0]);
		} catch (error) {
			const failure =
				error instanceof NotReadyError
					? new Error(
							'[ecopages] A Solid component read async content that was not ready, outside every <Loading>. Put <Loading> around it, or read it in the JSX the component returns.',
							{ cause: error },
						)
					: error;
			onFailure(failure);
			queueMicrotask(() => end(failure));
			return undefined;
		}
	}) as SolidView;
}

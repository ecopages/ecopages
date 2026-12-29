import { PARTIAL_HYDRATION_ATTRIBUTE, type RenderDelivery } from '@ecopages/core/integration';
import { renderToStream, renderToString } from '@solidjs/web';
import type { LazyModules } from './lazy-modules.ts';
import { guardView } from './guard-view.ts';
import { watchDelivery } from './watch-delivery.ts';

export type SolidRenderInput = {
	view: () => unknown;
	/** What the ids of this render start with, unique in the document. */
	renderId: string;
	/**
	 * Whether the browser hydrates the view, and so renders the content the server could not finish. A finished view
	 * it does not hydrate comes without Solid's scripts, which hold the data for that.
	 */
	hydrates: boolean;
	lazy?: LazyModules;
	/** Missing for a render outside a route, which has no time limit and nobody to report to. */
	delivery?: RenderDelivery;
};

export type SolidView = Parameters<typeof renderToStream>[0];
export type SolidOnError = NonNullable<NonNullable<Parameters<typeof renderToStream>[1]>['onError']>;

/**
 * Renders what is ready now, with the fallback of each `<Loading>` whose content is not. The browser renders that
 * content of a view it hydrates.
 *
 * @throws When content outside every `<Loading>` is not ready.
 */
export function renderFallbacks(
	{ view, renderId, hydrates, lazy, delivery }: SolidRenderInput,
	reason: unknown,
): string {
	try {
		const html = renderToString(view as SolidView, {
			renderId,
			nonce: delivery?.nonce,
			noScripts: !hydrates,
			...lazy?.options((error) => delivery?.onError(error, { retriesInBrowser: false })),
			onError: () => undefined,
		});
		delivery?.onError(reason, { retriesInBrowser: hydrates });
		return html;
	} catch (error) {
		throw new Error(
			'[ecopages] A Solid render reached its time limit while content outside every <Loading> was still pending. Put <Loading> around content that can be slow.',
			{ cause: error instanceof Error && error.cause !== undefined ? error : reason },
		);
	}
}

/**
 * Renders a view with all its async content in place.
 *
 * @remarks
 * Solid gives an aborted render no HTML. At the time limit the view renders a second time without waiting, so the
 * Page still answers. For a visitor who left, nothing renders again.
 *
 * The browser never makes up for content that failed: it gets the error, shows the nearest `<Errored>`, and without
 * one stops the whole Page. So core must not store the result.
 *
 * @throws What failed outside every boundary, or the reason of the disconnect.
 */
export async function renderFinished(input: SolidRenderInput): Promise<string> {
	const { view, renderId, hydrates, lazy, delivery } = input;
	delivery?.clientSignal?.throwIfAborted();
	const { signal, abort, stop } = watchDelivery(delivery);
	let failure: { error: unknown } | undefined;
	const onError = ((error: unknown, { handling }: { handling: string }) => {
		if (handling === 'failed' || !delivery) failure ??= { error };
		else delivery.onError(error, { retriesInBrowser: false });
	}) as SolidOnError;
	const guarded = guardView(view, (error) => {
		failure ??= { error };
		abort(error);
	});
	try {
		const html = await renderToStream(guarded, {
			renderId,
			nonce: delivery?.nonce,
			noScripts: !hydrates,
			...lazy?.options((error) => (failure ??= { error })),
			signal,
			onError,
		});
		if (failure) throw failure.error;
		return html;
	} catch (error) {
		if (failure) throw failure.error;
		if (!signal.aborted || delivery?.clientSignal?.aborted) throw error;
	} finally {
		stop();
	}
	return renderFallbacks(input, signal.reason);
}

/**
 * Identifies Solid's own serialized data by its per-render seroval header, so a fragment can activate that data
 * without starting unrelated scripts in the Component's HTML.
 */
export function markHydrationData(html: string, renderId: string): string {
	const header = `(self.$R=self.$R||{})[${JSON.stringify(renderId)}]=[];`;
	if (!html.includes(header)) return html;
	return html.replace(/<script(?: nonce="[^"]*")?>/g, (tag, offset: number) =>
		html.startsWith(header, offset + tag.length) ? `${tag.slice(0, -1)} ${PARTIAL_HYDRATION_ATTRIBUTE}>` : tag,
	);
}

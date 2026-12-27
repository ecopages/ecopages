import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { LateFrame, RenderDelivery, StreamedRender } from '@ecopages/core/integration';
import { renderToStream } from '@solidjs/web';
import { createFragmentMarks, markFragments, removeMarks } from '../solid-internals/mark-fragments.ts';
import {
	closeDocument,
	readDroppedFragment,
	readFragments,
	withoutDocumentTail,
} from '../solid-internals/stream-format.ts';
import { UnsupportedSolidError } from '../solid-internals/unsupported-solid-error.ts';
import { renderFallbacks, type SolidOnError, type SolidRenderInput } from './finished-render.ts';
import { guardView } from './guard-view.ts';
import { watchDelivery } from './watch-delivery.ts';

export type SolidStreamInput = SolidRenderInput & {
	delivery: RenderDelivery;
	/** Whether the view renders the `<html>` element. */
	isDocument: boolean;
};

/**
 * Turns the text Solid writes into a shell and late frames.
 *
 * @remarks
 * Solid joins writes that follow each other closely, so its first write can hold late content too. The mark, written
 * through `onCompleteShell`, tells where the shell ends. It is random, so no content can hold it.
 */
class SolidOutput {
	readonly mark = `<!--eco-shell-${randomUUID()}-->`;
	readonly fragmentMarks = createFragmentMarks();
	private readonly input: SolidStreamInput;
	private readonly onShell: (shell: string) => void;
	private readonly ready: LateFrame[] = [];
	private text = '';
	private hasShell = false;
	private ended = false;
	private failure?: { error: unknown };
	private change = Promise.withResolvers<void>();

	constructor(input: SolidStreamInput, onShell: (shell: string) => void) {
		this.input = input;
		this.onShell = onShell;
	}

	write(text: string): void {
		this.text += text;
		if (!this.hasShell && !this.takeShell()) return;
		const late = this.input.isDocument ? withoutDocumentTail(this.text) : this.text;
		this.text = '';
		try {
			this.ready.push(...readFragments(late, this.fragmentMarks));
		} catch (error) {
			this.failure ??= { error };
		}
		this.notify();
	}

	end(): void {
		this.ended = true;
		this.notify();
	}

	async *readFrames(): AsyncGenerator<LateFrame> {
		while (true) {
			const frame = this.ready.shift();
			if (frame) {
				let dropped = false;
				yield { ...frame, onDropped: () => (dropped = true) };
				const rest = dropped ? readDroppedFragment(frame) : '';
				if (rest) yield { before: rest, html: '', after: '' };
				continue;
			}
			if (this.failure) throw this.failure.error;
			if (this.ended) return;
			await this.change.promise;
		}
	}

	private takeShell(): boolean {
		const end = this.text.indexOf(this.mark);
		if (end < 0) return false;
		const shell = removeMarks(this.text.slice(0, end), this.fragmentMarks);
		this.text = this.text.slice(end + this.mark.length);
		this.hasShell = true;
		this.onShell(this.input.isDocument ? closeDocument(shell) : shell);
		return true;
	}

	private notify(): void {
		this.change.resolve();
		this.change = Promise.withResolvers<void>();
	}
}

/**
 * Renders a view to its shell, with the fallback of each `<Loading>` that waits, and then the content of each one.
 *
 * @remarks
 * At the time limit, a `<Loading>` that still waits keeps its fallback. A shell that is not ready by then renders
 * once more without waiting, as a finished render does. That render runs in the async context of this call, so its
 * Foreign Children queue on this render: an `abort` listener would run it in the context of whoever aborted, and the
 * time limit is one signal for all renders of a route.
 *
 * @throws What failed outside every boundary before the shell was ready, or the reason of the disconnect.
 */
export async function streamView(input: SolidStreamInput): Promise<StreamedRender> {
	const { view, renderId, lazy, delivery } = input;
	delivery.clientSignal?.throwIfAborted();
	const { signal, abort, stop } = watchDelivery(delivery);
	return new Promise((resolve, reject) => {
		let hasShell = false;
		let failed = false;
		const output = new SolidOutput(input, (shell) => {
			hasShell = true;
			resolve({ shell, frames: output.readFrames() });
		});
		const end = () => {
			stop();
			if (!hasShell && !failed)
				reject(new UnsupportedSolidError('ended a stream whose shell @ecopages/solid cannot find'));
			output.end();
		};
		const fail = (error: unknown) => {
			failed = true;
			stop();
			reject(error);
			output.end();
		};
		const onAbort = () => {
			if (failed) return;
			stop();
			const clientLeft = delivery.clientSignal?.aborted;
			if (hasShell) {
				if (!clientLeft) delivery.onError(signal.reason, { retriesInBrowser: false });
			} else if (clientLeft) {
				reject(signal.reason);
			} else {
				try {
					resolve({ shell: renderFallbacks(input, signal.reason), frames: output.readFrames() });
				} catch (error) {
					reject(error);
				}
			}
			output.end();
		};
		signal.addEventListener('abort', AsyncLocalStorage.bind(onAbort), { once: true });
		const onError = ((error: unknown, { handling }: { handling: string }) => {
			if (handling === 'failed' && !hasShell) {
				fail(error);
			} else {
				delivery.onError(error, { retriesInBrowser: false });
			}
		}) as SolidOnError;
		const guarded = guardView(view, (error) => {
			fail(error);
			abort(error);
		});
		renderToStream(markFragments(guarded, output.fragmentMarks), {
			renderId,
			nonce: delivery.nonce,
			...lazy?.options((error) => {
				if (hasShell) delivery.onError(error, { retriesInBrowser: false });
				else fail(error);
			}),
			signal,
			onError,
			onCompleteShell: ({ write }) => write(output.mark),
		}).pipe({ write: (text) => output.write(text), end });
	});
}

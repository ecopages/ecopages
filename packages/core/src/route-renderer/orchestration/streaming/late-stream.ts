import type { LateFrame } from '../../../types/streamed-render.ts';

const STOPPED = Symbol('stopped');

type LayoutChildren = {
	/** Marks where the children start; it is stripped from every frame. */
	marker: string;
	/** Fails or reports a Layout that dropped its children. */
	onMissing?: () => void;
};

/** The late frames of one render, completed and ordered against the frames of the renders around it. */
export class LateStream {
	private readonly holds: Promise<boolean>[] = [];
	private readonly childrenSent = Promise.withResolvers<boolean>();
	private children?: LayoutChildren;
	private childrenFound = false;
	private discarded = false;
	private readonly frames: AsyncIterable<LateFrame>;
	private readonly completeHtml: (html: string) => Promise<string>;

	/** `completeHtml` resolves Foreign Subtrees and server-renders custom elements in a frame's `html`. */
	constructor(frames: AsyncIterable<LateFrame>, completeHtml: (html: string) => Promise<string>) {
		this.frames = frames;
		this.completeHtml = completeHtml;
	}

	/**
	 * Declares that this render is a Layout around the renders of `inner`.
	 *
	 * @remarks
	 * Unless the shell holds the children, `inner` waits for the frame that does, since their placeholders are in it.
	 * A Layout whose frames end without it drops `inner`, so content it left out is never sent.
	 */
	wrapChildren(options: {
		marker: string;
		renderedInShell: boolean;
		inner: readonly LateStream[];
		onMissing: () => void;
	}): void {
		const { marker, renderedInShell, inner, onMissing } = options;
		this.children = { marker, onMissing: renderedInShell ? undefined : onMissing };
		if (renderedInShell) return;
		for (const stream of inner) stream.holds.push(this.childrenSent.promise);
	}

	/** Sends none of this render's frames, for a render whose shell the document does not hold. */
	discard(): void {
		this.discarded = true;
	}

	/** Pushes each frame once it is complete and nothing holds it, until the frames end or `stopped` settles. */
	async send(
		push: (frame: LateFrame) => void,
		stopped: Promise<void>,
		onError: (error: unknown) => void,
	): Promise<void> {
		let iterator: AsyncIterator<LateFrame> | undefined;
		try {
			iterator = this.frames[Symbol.asyncIterator]();
			if (this.discarded) return;

			const released = Promise.all(this.holds);
			const end = this.whenOver(stopped);
			const unlessOver = <T>(work: T | Promise<T>) => Promise.race([work, end]);

			while (true) {
				const next = await unlessOver(iterator.next());
				if (next === STOPPED) return;
				if (next.done) break;

				const { before, html, after } = next.value;
				const completed = await unlessOver(html ? this.completeHtml(html) : html);
				if (completed === STOPPED) return;
				const allowed = await unlessOver(released);
				if (allowed === STOPPED || !allowed.every(Boolean)) return;
				this.pushFrame(push, { before, html: completed, after });
			}

			const allowed = await unlessOver(released);
			if (allowed !== STOPPED && allowed.every(Boolean)) this.reportMissingChildren();
		} catch (error) {
			onError(error);
		} finally {
			this.childrenSent.resolve(false);
			iterator?.return?.().catch(() => {});
		}
	}

	/** Settles when nothing more of this render may be sent: the reader stopped, or a Layout around it dropped it. */
	private whenOver(stopped: Promise<void>): Promise<typeof STOPPED> {
		return new Promise((resolve) => {
			void stopped.then(() => resolve(STOPPED));
			for (const hold of this.holds) void hold.then((sent) => sent || resolve(STOPPED));
		});
	}

	private pushFrame(push: (frame: LateFrame) => void, frame: LateFrame): void {
		const marker = this.children?.marker;
		if (marker === undefined || !frame.html.includes(marker)) {
			push(frame);
			return;
		}
		push({ ...frame, html: frame.html.replaceAll(marker, '') });
		this.childrenFound = true;
		this.childrenSent.resolve(true);
	}

	private reportMissingChildren(): void {
		if (!this.childrenFound) this.children?.onMissing?.();
	}
}

/**
 * Merges the frames of several renders into one sequence.
 *
 * @remarks
 * Every render is read and completed on its own, so a slow one holds back no other. The frames of one render keep
 * their order.
 */
export function mergeLateStreams(
	streams: readonly LateStream[],
	onError: (error: unknown) => void,
): AsyncIterable<LateFrame> {
	return {
		[Symbol.asyncIterator]() {
			const ready: LateFrame[] = [];
			const stop = Promise.withResolvers<void>();
			let change = Promise.withResolvers<void>();
			let running = streams.length;
			let closed = false;
			const notify = () => {
				change.resolve();
				change = Promise.withResolvers<void>();
			};

			for (const stream of streams) {
				const push = (frame: LateFrame) => {
					ready.push(frame);
					notify();
				};
				void stream.send(push, stop.promise, onError).finally(() => {
					running -= 1;
					notify();
				});
			}

			const done = { done: true as const, value: undefined };
			return {
				async next(): Promise<IteratorResult<LateFrame>> {
					while (!closed) {
						const frame = ready.shift();
						if (frame) return { done: false, value: frame };
						if (running === 0) break;
						await change.promise;
					}
					return done;
				},
				async return(): Promise<IteratorResult<LateFrame>> {
					closed = true;
					stop.resolve();
					notify();
					return done;
				},
			};
		},
	};
}

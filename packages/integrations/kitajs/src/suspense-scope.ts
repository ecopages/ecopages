import { Readable } from 'node:stream';
import {
	addTriggerAttribute,
	getComponentRenderContext,
	type LateFrame,
	type RenderDelivery,
} from '@ecopages/core/integration';
import {
	abortSuspenseRequest,
	type RequestData,
	runWithAutoSuspense,
	SuspenseRoot,
	SuspenseScript,
} from '@kitajs/html/suspense';

const RENDER_ID_PREFIX = 'kita-';

/** One settled boundary as Kita 5 writes it: a template with the content, then the script that reveals it. */
const BOUNDARY_CHUNK =
	/^(<template id="N:([^"]+)" data-sr>)([\s\S]*)(<\/template><script)( id="S:\2" data-ss>\$KITA_RC\("\2"\)<\/script>)$/;

/** A tag, or a comment or raw text element whose content only looks like tags. */
const TAG =
	/<!--[\s\S]*?-->|<(script|style|textarea|title|iframe)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1\s*>|<(\/?)([a-z][^\s/>]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gi;

const scopes = new WeakMap<object, KitaSuspenseScope[]>();

/** Keeps a boundary that rejects after its scope stopped reading from being an unhandled rejection. */
const ignoreError = () => {};

/**
 * The Kita Suspense request of one render, so that no two renders share boundary numbers, order or state.
 *
 * @remarks
 * The state is registered before the content renders, with its root pending, as `renderToStream` does. Otherwise Kita
 * would drop it as soon as the boundaries created so far settle, and number later ones from the start again. Its
 * stream is read here and not through `resolveHtmlStream`, which ends the response at the first boundary that rejects.
 */
export class KitaSuspenseScope {
	private readonly delivery?: RenderDelivery;
	private readonly data: RequestData;
	/** The content of each settled boundary, and the reveal markup around it. */
	private readonly settled = new Map<string, LateFrame>();
	/** The settled boundaries no frame was returned for yet, in the order they settled. */
	private readonly unsent: string[] = [];
	/** The boundaries whose fallback the document or a returned frame holds, with the lazy trigger on each wrapper. */
	private readonly visible = new Map<string, string | undefined>();
	/** The boundaries whose fallback the last returned frame holds, itself or in children passed to a Foreign Child. */
	private inLastFrame: string[] = [];
	private helperScript = '';
	private released = false;
	private streaming = false;
	private failure?: { error: unknown };
	private unreadable?: Error;
	private change = Promise.withResolvers<void>();

	constructor(delivery: RenderDelivery | undefined) {
		this.delivery = delivery;
		const rid = `${RENDER_ID_PREFIX}${delivery?.renderId ?? 'partial'}-${SuspenseRoot.requestCounter++}`;
		this.data = {
			rid,
			stream: new Readable({ objectMode: true, read() {} }),
			running: 0,
			nextBoundaryId: 0,
			pendingRoot: true,
			sent: false,
			responseStream: undefined,
		};
		SuspenseRoot.requests.set(rid, this.data);
		this.data.stream.on('data', (chunk: string) => this.receive(chunk));
		this.data.stream.on('end', () => this.release());
		this.data.stream.on('error', (error) => this.report(error));
	}

	/** The scopes with a boundary whose render ran in the current component render context. */
	static current(): readonly KitaSuspenseScope[] {
		const context = getComponentRenderContext();
		return (context && scopes.get(context)) ?? [];
	}

	/**
	 * Runs the render that creates the boundaries. A throw releases the request.
	 *
	 * @remarks
	 * In a document that streams, the render also ends with the signal. A finished render waits for its content
	 * until the client leaves, without a time limit. Content that is still running after a throw, outside every
	 * boundary, can create one in a released request. Kita gives it a new state with no error listener, as
	 * `renderToStream` does, so its rejection is unhandled.
	 */
	async render<T>(content: () => T | Promise<T>): Promise<T> {
		try {
			const result = await this.untilAbort(runWithAutoSuspense(this.data.rid, content));
			this.keepForQueuedChildren();
			this.data.pendingRoot = false;
			if (this.data.running === 0) {
				this.data.stream.push(null);
				await this.whenReleased();
			} else {
				this.releaseOnAbort();
			}
			return result;
		} catch (error) {
			this.release();
			throw error;
		}
	}

	/**
	 * Waits for content outside every boundary, no longer than the signal of a document that streams allows, or than
	 * the client of a finished one stays.
	 *
	 * @remarks
	 * A render that starts after the abort, such as the Html template around a Page that used up the time, still returns
	 * what needs no waiting, so the abort comes after the pending microtasks.
	 *
	 * @throws The reason of the abort.
	 */
	private async untilAbort<T>(rendering: T | Promise<T>): Promise<T> {
		const signal = this.delivery?.streams ? this.delivery.signal : this.delivery?.clientSignal;
		if (!signal) return rendering;

		const aborted = Promise.withResolvers<never>();
		const abort = () => {
			this.abandon(rendering);
			aborted.reject(signal.reason);
		};
		const immediate = signal.aborted ? setImmediate(abort) : undefined;
		signal.addEventListener('abort', abort, { once: true });
		try {
			return await Promise.race([rendering, aborted.promise]);
		} finally {
			clearImmediate(immediate);
			signal.removeEventListener('abort', abort);
		}
	}

	/**
	 * Stops reading the request while its content still runs, outside every boundary.
	 *
	 * @remarks
	 * The state stays registered with its root pending until the content settles, so a boundary created until then finds
	 * it. Kita then deletes it with the last boundary.
	 */
	private abandon(rendering: unknown): void {
		this.released = true;
		this.stopReading();
		const settled = () => {
			this.data.pendingRoot = false;
			if (this.data.running === 0) abortSuspenseRequest(this.data.rid, this.data);
		};
		void Promise.resolve(rendering).then(settled, settled);
	}

	/**
	 * Waits for every boundary and returns `html` with the content in place of each fallback wrapper.
	 *
	 * @remarks
	 * A boundary that failed, or was still pending when the signal aborted, leaves its fallback.
	 *
	 * @throws The first failed boundary, when the render has no delivery to report it to.
	 */
	async finish(html: string): Promise<string> {
		await this.whenReleased();
		if (this.unreadable) throw this.unreadable;
		if (this.failure) throw this.failure.error;
		return this.reveal(html);
	}

	/** Returns the late frames of `shell`, each after the shell or the frame that holds its fallback. */
	stream(shell: string): AsyncIterable<LateFrame> {
		this.streaming = true;
		this.see(shell);
		return {
			[Symbol.asyncIterator]: () => ({
				next: () => this.nextFrame(),
				return: async () => {
					this.release();
					return { done: true as const, value: undefined };
				},
			}),
		};
	}

	/**
	 * Handles the children this render passed to a Foreign Child, which the markup it returned does not hold.
	 *
	 * @returns The children to render, with the content in place for a finished render.
	 */
	placeQueuedChildren(children: string): string {
		if (!this.streaming) return this.reveal(children);
		this.see(children);
		return children;
	}

	/** Lets the `renderQueuedChildren` hook, which core calls after the render, find this scope. */
	private keepForQueuedChildren(): void {
		const context = getComponentRenderContext();
		if (context && this.data.nextBoundaryId > 0) scopes.set(context, [...KitaSuspenseScope.current(), this]);
	}

	private async nextFrame(): Promise<IteratorResult<LateFrame>> {
		while (true) {
			if (this.unreadable) throw this.unreadable;
			const at = this.unsent.findIndex((key) => this.visible.has(key));
			if (at !== -1) {
				const [key] = this.unsent.splice(at, 1);
				return { done: false, value: this.takeFrame(key!) };
			}
			if (this.released) return { done: true, value: undefined };
			await this.change.promise;
		}
	}

	private takeFrame(key: string): LateFrame {
		const frame = this.settled.get(key)!;
		const html = keepTrigger(frame.html, this.visible.get(key));
		this.inLastFrame = [];
		this.see(html);
		const { helperScript } = this;
		this.helperScript = '';
		return { ...frame, before: `${helperScript}${frame.before}`, html, onDropped: () => this.drop(helperScript) };
	}

	/** Keeps the boundaries inside a frame core dropped from being sent, and the helper script for the next frame. */
	private drop(helperScript: string): void {
		for (const key of this.inLastFrame) this.visible.delete(key);
		this.helperScript = helperScript;
	}

	private receive(chunk: string): void {
		const nonce = this.delivery?.nonce ? ` nonce="${this.delivery.nonce}"` : '';
		if (chunk === SuspenseScript) {
			this.helperScript = chunk.replace('<script', `<script${nonce}`);
			return;
		}

		const match = BOUNDARY_CHUNK.exec(chunk);
		if (match) {
			const [, before, key, html, closing, script] = match;
			this.settled.set(key!, { before: before!, html: html!, after: `${closing}${nonce}${script}` });
			this.unsent.push(key!);
		} else {
			this.unreadable = new Error(
				`[ecopages] @kitajs/html wrote a Suspense chunk this version of @ecopages/kitajs cannot read: ${chunk.slice(0, 120)}`,
			);
		}
		this.notify();
	}

	/**
	 * Marks the boundaries whose fallback is in `html` as ready to send.
	 *
	 * @remarks
	 * It reads the trigger a wrapper has now. A lazy Component around this render that has no element of its own puts its
	 * trigger on the wrapper later, and streamed content does not receive that one.
	 */
	private see(html: string): void {
		for (const [, trigger, key] of html.matchAll(this.fallbackWrappers())) {
			if (!this.visible.has(key!)) this.inLastFrame.push(key!);
			this.visible.set(key!, trigger);
		}
		this.notify();
	}

	/** @throws When a fallback has an unclosed `div`, so where its wrapper ends is unknown. */
	private reveal(html: string): string {
		const wrappers = this.fallbackWrappers();
		let revealed = '';
		let copied = 0;
		for (let wrapper = wrappers.exec(html); wrapper; wrapper = wrappers.exec(html)) {
			const [, trigger, key] = wrapper;
			const closing = findClosingDiv(html, wrappers.lastIndex);
			if (!closing) {
				throw new Error(
					`[ecopages] The AutoSuspense wrapper of boundary ${key} has no closing </div>. Close every <div> in its fallback.`,
				);
			}
			const content = this.settled.get(key!)?.html ?? html.slice(wrappers.lastIndex, closing.start);
			revealed += `${html.slice(copied, wrapper.index)}${keepTrigger(this.reveal(content), trigger)}`;
			copied = closing.end;
			wrappers.lastIndex = closing.end;
		}
		return `${revealed}${html.slice(copied)}`;
	}

	/** Kita's wrappers of this scope, which hold a lazy trigger when a boundary is the root of a lazy Component. */
	private fallbackWrappers(): RegExp {
		return new RegExp(`<div(?: data-eco-trigger="([^"]*)")? id="B:(${this.data.rid}:\\d+)" data-sf>`, 'g');
	}

	private report(error: unknown): void {
		if (this.delivery) this.delivery.onError(error, { retriesInBrowser: false });
		else this.failure ??= { error };
	}

	private async whenReleased(): Promise<void> {
		while (!this.released) await this.change.promise;
	}

	private releaseOnAbort(): void {
		const signal = this.delivery?.signal;
		if (!signal) return;
		const abandon = () => {
			if (this.released || this.data.running === 0) return;
			this.report(signal.reason);
			this.release();
		};
		if (signal.aborted) abandon();
		else signal.addEventListener('abort', abandon, { once: true });
	}

	/**
	 * Stops reading the request, and releases it once no content can create another boundary.
	 *
	 * @remarks
	 * While a boundary is pending, its content can still create a nested one. Deleting the state then would let Kita
	 * create a new one with no error listener, so a rejection there would be unhandled. The state stays registered
	 * instead, and Kita deletes it when the last boundary settles. Removing the listeners leaves it with no reference to
	 * this scope; content that never settles keeps only the empty state.
	 */
	private release(): void {
		if (this.released) return;
		this.released = true;
		this.data.pendingRoot = false;
		if (this.data.running === 0) {
			abortSuspenseRequest(this.data.rid, this.data);
		} else {
			this.stopReading();
		}
		this.notify();
	}

	private stopReading(): void {
		this.data.stream.removeAllListeners('data').removeAllListeners('end').removeAllListeners('error');
		this.data.stream.on('error', ignoreError);
	}

	private notify(): void {
		this.change.resolve();
		this.change = Promise.withResolvers<void>();
	}
}

/** Moves a lazy trigger from a fallback wrapper to the content that replaces it. */
function keepTrigger(content: string, trigger: string | undefined): string {
	return trigger === undefined ? content : addTriggerAttribute(content, trigger);
}

/** Where the `</div>` that closes the element opened right before `from` starts and ends. */
function findClosingDiv(html: string, from: number): { start: number; end: number } | undefined {
	const tags = new RegExp(TAG);
	tags.lastIndex = from;
	let depth = 1;
	for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
		if (tag[3]?.toLowerCase() !== 'div') continue;
		depth += tag[2] ? -1 : 1;
		if (depth === 0) return { start: tag.index, end: tags.lastIndex };
	}
	return undefined;
}

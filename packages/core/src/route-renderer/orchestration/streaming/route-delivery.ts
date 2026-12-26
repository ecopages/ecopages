import { formatErrorChain } from '../../../utils/format-error-chain.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { getComponentRenderContext } from '../../../eco/component-render-context.ts';
import type { RouteRenderContextState } from '../foreign-child/render-session.ts';
import { createDocumentStream } from './document-stream.ts';
import { LateStream, mergeLateStreams } from './late-stream.ts';
import { RENDER_TIME_LIMIT_MS, RenderLifetime } from './render-lifetime.ts';
import type { LateFrame, RenderDelivery } from '../../../types/streamed-render.ts';

export type RouteDeliveryOptions = {
	/** Names the Page in logs and errors. */
	pageName: string;
	/**
	 * Tells this document from any other the browser can show content of at the same time, such as the page a client
	 * navigation comes from. Every render id starts with it.
	 *
	 * @remarks
	 * HTML that is stored must be the same on every render, so for a document it comes from its route, not from chance.
	 */
	documentId: string;
	/** Whether the Page, Layout and Html renders send their late content after the shell. */
	streams: boolean;
	/** Whether a boundary the browser cannot retry fails the render, so a broken Page is never stored. */
	rejectsFailedBoundaries: boolean;
	/** The CSP nonce of every script and style tag of the document. */
	nonce?: string;
	/** Aborts when the client this render is for disconnects. Left out for a render whose result others share. */
	clientSignal?: AbortSignal;
};

/**
 * @remarks
 * The characters of a CSP `base64-value`, so a nonce cannot end the attribute or the header source it is written in.
 */
const CSP_NONCE = /^[A-Za-z0-9+/_-]+={0,2}$/;

/**
 * What every render of one route shares to deliver content that is not ready with the markup around it: render ids,
 * the time limit, failures and late frames.
 */
export class RouteDelivery {
	/** The late content of the streaming renders, in the order they finished their shells. */
	readonly lateStreams: LateStream[] = [];
	/** The renderers that server-render the custom elements late content holds. */
	customElementRenderers: ReadonlyArray<{ renderCustomElements(html: string): Promise<string> }> = [];
	private renderCount = 0;
	private activeLifetime?: RenderLifetime;
	private finished = false;
	private failure?: { error: unknown };

	private readonly options: RouteDeliveryOptions;

	/** @throws When the nonce is not a valid CSP nonce. */
	constructor(options: RouteDeliveryOptions) {
		if (options.nonce !== undefined && !CSP_NONCE.test(options.nonce)) {
			throw new Error(
				`[ecopages] ${options.pageName} was given an invalid CSP nonce. Use base64 or base64url characters, with optional trailing "=".`,
			);
		}
		this.options = options;
	}

	get streams(): boolean {
		return this.options.streams;
	}

	/** Whether the time limit passed or the client left, so content can be missing that no component dropped. */
	get aborted(): boolean {
		return this.activeLifetime?.signal.aborted ?? false;
	}

	get hasLateContent(): boolean {
		return this.lateStreams.length > 0;
	}

	/** Starts the time limit on first use, so a render that never waits for anything has none. It never runs after {@link finish}. */
	private get lifetime(): RenderLifetime {
		if (this.activeLifetime) return this.activeLifetime;
		this.activeLifetime = new RenderLifetime({
			pageName: this.options.pageName,
			timeLimitMs: RENDER_TIME_LIMIT_MS,
			clientSignal: this.options.clientSignal,
			logger: {
				warn: (message) => appLogger.warn(message),
				error: (message, error) => appLogger.error(message, formatErrorChain(error)),
			},
		});
		if (this.finished) this.activeLifetime.finish();
		return this.activeLifetime;
	}

	/** Returns an id no other render of the document has. */
	createRenderId(): string {
		this.renderCount += 1;
		return `eco-${this.options.documentId}-${this.renderCount}`;
	}

	createRenderDelivery(): RenderDelivery {
		const lifetime = () => this.lifetime;
		return {
			renderId: this.createRenderId(),
			streams: this.options.streams,
			nonce: this.options.nonce,
			clientSignal: this.options.clientSignal,
			get signal() {
				return lifetime().signal;
			},
			onError: (error, failure) => this.reportFailure(error, failure),
		};
	}

	addLateStream(frames: AsyncIterable<LateFrame>, completeHtml: (html: string) => Promise<string>): LateStream {
		const stream = new LateStream(frames, completeHtml);
		this.lateStreams.push(stream);
		return stream;
	}

	/**
	 * Fails a render that a disconnect aborted, so markup that lost content is never returned as a finished response.
	 *
	 * @remarks
	 * A render that never read its signal lost nothing, so it still returns its markup.
	 *
	 * @throws The reason of the disconnect.
	 */
	assertNotAbandoned(): void {
		if (this.activeLifetime?.abandoned) throw this.activeLifetime.abandoned.reason;
	}

	/**
	 * @throws When {@link RouteDeliveryOptions.rejectsFailedBoundaries} and a boundary the browser cannot retry
	 * failed.
	 */
	assertNoFailedBoundaries(): void {
		if (!this.failure) return;
		const { error } = this.failure;
		const cause = error instanceof Error ? error.message : String(error);
		throw new Error(
			`[ecopages] ${this.options.pageName} has a boundary that failed and cannot be retried in the browser: ${cause}`,
			{ cause: error },
		);
	}

	/** Sends `shell`, then the late content of every streaming render. */
	createDocument(shell: string): ReadableStream<Uint8Array> {
		const lifetime = this.lifetime;
		const frames = mergeLateStreams(this.lateStreams, lifetime.reportError);
		return createDocumentStream({ shell, frames }, { lifetime });
	}

	/** Ends the time limit of a render with nothing left to produce. */
	finish(): void {
		this.finished = true;
		this.activeLifetime?.finish();
	}

	/** Aborts what is still pending after a render that threw, whose late content nobody will read. */
	abandon(reason: unknown): void {
		this.lifetime.abandon(reason);
	}

	private reportFailure(error: unknown, failure: { retriesInBrowser: boolean; isLogged?: boolean }): void {
		if (this.options.rejectsFailedBoundaries && !failure.retriesInBrowser) {
			this.failure ??= { error };
			return;
		}
		if (!failure.isLogged) this.lifetime.reportError(error);
	}
}

/** The delivery of the route or view render running now, if any. */
export function getRouteDelivery(): RouteDelivery | undefined {
	return getComponentRenderContext<RouteRenderContextState>()?.renderState?.session?.delivery;
}

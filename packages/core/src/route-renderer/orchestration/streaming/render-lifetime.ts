import { ClientDisconnectedError } from '../../../errors/client-disconnected-error.ts';
import { shouldLogPageFailure } from '../../../errors/http-error-page-contract.ts';
import { isCausedByAbort } from '../../../errors/is-caused-by-abort.ts';

/** The abort reason of a render that passed its time limit. */
export class RenderTimeLimitError extends Error {
	override readonly name = 'RenderTimeLimitError';

	constructor(timeLimitMs: number) {
		super(`The render did not finish within ${timeLimitMs} ms.`);
	}
}

/** How long one render may take, from its first boundary until its last content. */
export const RENDER_TIME_LIMIT_MS = 10_000;

/** How long a render may still send closing frames after its time limit; React sends its retry scripts then. */
export const CLOSING_FRAMES_MS = 500;

export type RenderLifetimeLogger = {
	warn: (message: string) => void;
	error: (message: string, error: unknown) => void;
};

export type RenderLifetimeOptions = {
	/** Names the Page in the log. */
	pageName: string;
	timeLimitMs: number;
	logger: RenderLifetimeLogger;
	/** Aborts when the client this render is for disconnects. Left out for a render whose result others share. */
	clientSignal?: AbortSignal;
};

/**
 * Owns when one render has to stop, and what its failures log.
 *
 * @remarks
 * The time limit covers rendering and not the transfer, so call {@link RenderLifetime.finish} once the render has no
 * content left to produce.
 */
export class RenderLifetime {
	private readonly controller = new AbortController();
	private readonly options: RenderLifetimeOptions;
	private readonly stop = Promise.withResolvers<void>();
	private timer: ReturnType<typeof setTimeout>;
	private abandonment?: { reason: unknown };

	constructor(options: RenderLifetimeOptions) {
		this.options = options;
		this.timer = setTimeout(() => this.expire(), options.timeLimitMs);
		if (options.clientSignal?.aborted) this.followClient();
		else options.clientSignal?.addEventListener('abort', this.followClient, { once: true });
	}

	get signal(): AbortSignal {
		return this.controller.signal;
	}

	/**
	 * Why nobody waits for the render any more: the client left, or the render threw.
	 *
	 * @remarks
	 * Also set when the client leaves after the time limit, which the signal's reason cannot show.
	 */
	get abandoned(): { readonly reason: unknown } | undefined {
		return this.abandonment;
	}

	/** Settles when nothing more may be sent: at once on a disconnect, {@link CLOSING_FRAMES_MS} after the time limit. */
	get stopped(): Promise<void> {
		return this.stop.promise;
	}

	disconnect(): void {
		this.abandon(new ClientDisconnectedError());
	}

	/** Stops a render nobody waits for any more, such as one that threw before its shell was ready. */
	abandon(reason: unknown): void {
		this.abandonment ??= { reason };
		this.finish();
		this.controller.abort(reason);
		this.stop.resolve();
	}

	/** Ends the time limit, and stops following the client: a disconnect cannot abort a render that has ended. */
	finish(): void {
		clearTimeout(this.timer);
		this.options.clientSignal?.removeEventListener('abort', this.followClient);
	}

	/**
	 * Logs a failure under the Page's name.
	 *
	 * @remarks
	 * A failure the abort of the render caused adds nothing: a disconnect is no fault, and the time limit already
	 * logged its own warning. Any other failure is logged, also after a disconnect. The client's own signal is checked
	 * too, since content can follow it and a render that passed its time limit has another reason. A redirect or a 404 is
	 * no failure, but too late to answer the request, so it gives a warning that names no redirect target, whose query
	 * can hold a token.
	 */
	readonly reportError = (error: unknown): void => {
		if (isCausedByAbort(error, this.signal) || isCausedByAbort(error, this.options.clientSignal)) return;
		const { logger, pageName } = this.options;
		if (shouldLogPageFailure(error)) logger.error(`[ecopages] Late content of ${pageName} failed`, error);
		else
			logger.warn(
				`[ecopages] Late content of ${pageName} threw a redirect or an HttpError, which does not answer the request: the status stays 200. Throw it before the late content, for example in props.`,
			);
	};

	private readonly followClient = (): void => this.abandon(this.options.clientSignal?.reason);

	private expire(): void {
		const { logger, pageName, timeLimitMs } = this.options;
		logger.warn(
			`[ecopages] ${pageName} still had pending content after ${timeLimitMs} ms. Pending content in a boundary is left out, and pending content outside every boundary fails the render.`,
		);
		this.timer = setTimeout(() => this.stop.resolve(), CLOSING_FRAMES_MS);
		this.controller.abort(new RenderTimeLimitError(timeLimitMs));
	}
}

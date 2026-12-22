/** The abort reason of a render whose client went away. */
export class ClientDisconnectedError extends Error {
	override readonly name = 'ClientDisconnectedError';

	constructor() {
		super('The client disconnected before the Page finished rendering.');
	}
}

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
	private disconnected = false;

	constructor(options: RenderLifetimeOptions) {
		this.options = options;
		this.timer = setTimeout(() => this.expire(), options.timeLimitMs);
	}

	get signal(): AbortSignal {
		return this.controller.signal;
	}

	/** Also true when the client leaves after the time limit, which the signal's reason cannot show. */
	get isDisconnected(): boolean {
		return this.disconnected;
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
		this.disconnected = true;
		this.finish();
		this.controller.abort(reason);
		this.stop.resolve();
	}

	finish(): void {
		clearTimeout(this.timer);
	}

	/**
	 * Logs a failure under the Page's name.
	 *
	 * @remarks
	 * Nothing is logged after a disconnect, since nobody waits for the content. The time limit already logged its own
	 * warning, so a boundary that fails with it adds nothing, nor does one whose error wraps it, as the
	 * `AbortError` of a Node API does.
	 */
	readonly reportError = (error: unknown): void => {
		if (this.isDisconnected) return;
		const { aborted, reason } = this.signal;
		if (aborted && isCausedBy(error, reason)) return;
		this.options.logger.error(`[ecopages] Late content of ${this.options.pageName} failed`, error);
	};

	private expire(): void {
		const { logger, pageName, timeLimitMs } = this.options;
		logger.warn(
			`[ecopages] ${pageName} still had pending content after ${timeLimitMs} ms, so it was sent without it.`,
		);
		this.timer = setTimeout(() => this.stop.resolve(), CLOSING_FRAMES_MS);
		this.controller.abort(new RenderTimeLimitError(timeLimitMs));
	}
}

/** Whether `reason` is `error` or anywhere in its `cause` chain. */
function isCausedBy(error: unknown, reason: unknown): boolean {
	const seen = new Set<unknown>();
	for (let current = error; !seen.has(current); current = current instanceof Error ? current.cause : undefined) {
		if (current === reason) return true;
		seen.add(current);
	}
	return false;
}

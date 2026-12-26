/**
 * One piece of late content, sent after the shell.
 *
 * @remarks
 * The three parts are sent together and in this order. Core completes `html`: it resolves Foreign Subtree tokens and
 * server-renders custom elements there, so `html` must not wrap its content in a `<template>`, which custom-element
 * renderers skip. It can start with an element such as `<tr>`. `before` and `after` hold the Integration's own reveal
 * markup and are sent as they are. A frame that only carries a script leaves `html` empty.
 */
export type LateFrame = {
	before: string;
	html: string;
	after: string;
	/**
	 * Called, before the next frame is read, when core could not complete `html` and so sent no part of this frame.
	 *
	 * @remarks
	 * The Integration must send again what later frames need from this one, such as a helper script. A later frame whose
	 * fallback was in it must do no harm in the browser: leave that frame out, unless its reveal script does nothing
	 * when the fallback is missing. Core has already reported the error.
	 */
	onDropped?: () => void;
};

/** What core gives a render whose content may arrive late, or that must wait for that content. */
export type RenderDelivery = {
	/** Unique in the document, and made only of letters, digits, `-` and `_`, so it is safe in an id or a script. */
	renderId: string;
	/**
	 * Whether the document is sent while it renders, also for a Foreign Subtree, which itself renders finished.
	 *
	 * @remarks
	 * {@link signal} is then the only time limit. A finished document may end its waiting earlier.
	 */
	streams: boolean;
	/** Goes on every inline script the render emits. */
	nonce?: string;
	/**
	 * Aborts when the time limit passes, when the client leaves before the render has ended, or when the render
	 * throws. A client that leaves never aborts a render whose result is cached.
	 *
	 * @remarks
	 * The time limit starts at the first read, and at the latest when the response starts to stream. When it passes,
	 * core reads a stream for another 500 ms, for closing frames such as retry scripts, and then ends the document. A
	 * finished render has to settle by itself, so a render that waits must stop waiting when this signal aborts.
	 */
	signal: AbortSignal;
	/**
	 * Aborts only when the client leaves. Missing when the result is cached or the render answers no request.
	 *
	 * @remarks
	 * For a finished render that has a time limit of its own, or none: reading it does not start the one of
	 * {@link signal}. The render must fail with its reason.
	 */
	clientSignal?: AbortSignal;
	/**
	 * Reports a boundary that failed while the rest of the render goes on.
	 *
	 * @remarks
	 * Core logs it, unless `isLogged` says that the render did. HTML that is cached fails instead when the browser does not
	 * retry the boundary.
	 */
	onError: (error: unknown, failure: { retriesInBrowser: boolean; isLogged?: boolean }) => void;
};

/**
 * A render that sends its late content after its shell.
 *
 * @remarks
 * `frames` yields a frame only after the shell or the frame that holds its fallback. A throw from it loses the
 * remaining frames, so one failed boundary goes to {@link RenderDelivery.onError} instead.
 */
export type StreamedRender = {
	shell: string;
	frames: AsyncIterable<LateFrame>;
};

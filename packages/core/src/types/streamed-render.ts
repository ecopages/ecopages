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
};

/** What core gives a render whose content may arrive late, or that must wait for that content. */
export type RenderDelivery = {
	/** Unique in the document, and made only of letters, digits, `-` and `_`, so it is safe in an id or a script. */
	renderId: string;
	/** Goes on every inline script the render emits. */
	nonce?: string;
	/**
	 * Aborts when the time limit passes, when the client leaves a response that already streams, or when the render
	 * throws.
	 *
	 * @remarks
	 * The time limit starts at the first read, and at the latest when the response starts to stream. When it passes,
	 * core reads a stream for another 500 ms, for closing frames such as retry scripts, and then ends the document. A
	 * finished render has to settle by itself, so a render that waits must stop waiting when this signal aborts.
	 */
	signal: AbortSignal;
	/** Reports a boundary that failed while the rest of the render goes on. */
	onError: (error: unknown, failure: { retriesInBrowser: boolean }) => void;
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

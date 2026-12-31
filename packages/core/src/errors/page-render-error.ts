import { HttpError } from './http-error.ts';

/**
 * A Page or view that failed to render, with the failure as `cause`.
 *
 * @remarks
 * No `HttpError`, whose message is sent to the visitor: this one repeats the message of `cause`, which can hold what
 * only the log may show, such as a database address.
 */
export class PageRenderError extends Error {
	override name = 'PageRenderError';
}

/**
 * A view that failed to render as a partial. The API pipeline answers it with an error fragment, not the 500 page.
 */
export class PartialRenderError extends PageRenderError {
	override name = 'PartialRenderError';
}

/**
 * What a failed render throws: `cause` itself when it answers the request, otherwise a {@link PageRenderError}.
 *
 * @remarks
 * An `HttpError` from a Page, such as `NotFound` from a content lookup, keeps its status, and a `Response`, such as a
 * redirect, is the answer.
 */
export function toPageRenderError(cause: unknown): PageRenderError | HttpError | Response {
	return wrapRenderFailure(cause, PageRenderError, 'page');
}

/** {@link toPageRenderError} for a partial render: the failure it wraps is a {@link PartialRenderError}. */
export function toPartialRenderError(cause: unknown): PartialRenderError | HttpError | Response {
	return wrapRenderFailure(cause, PartialRenderError, 'partial');
}

function wrapRenderFailure<T extends PageRenderError>(
	cause: unknown,
	Failure: new (message: string, options: ErrorOptions) => T,
	subject: string,
): T | HttpError | Response {
	if (cause instanceof Failure || cause instanceof HttpError || cause instanceof Response) return cause;
	const reason = cause instanceof Error ? `: ${cause.message}` : '';
	return new Failure(`Error rendering ${subject}${reason}`, { cause });
}

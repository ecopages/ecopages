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
 * What a failed render throws: `cause` itself when it answers the request, otherwise a {@link PageRenderError}.
 *
 * @remarks
 * An `HttpError` from a Page, such as `NotFound` from a content lookup, keeps its status, and a `Response`, such as a
 * redirect, is the answer.
 */
export function toPageRenderError(cause: unknown): PageRenderError | HttpError | Response {
	if (cause instanceof PageRenderError || cause instanceof HttpError || cause instanceof Response) return cause;
	const reason = cause instanceof Error ? `: ${cause.message}` : '';
	return new PageRenderError(`Error rendering page${reason}`, { cause });
}

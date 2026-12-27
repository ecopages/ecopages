import { HttpError } from '@ecopages/core/errors';
import type { LitStaticRenderWorkerErrorMessage } from './lit-static-render-protocol.ts';

/**
 * Turns an error thrown in the Lit worker into the message posted to the main thread.
 *
 * @remarks
 * `postMessage` cannot carry an `Error` with its class, so the status of an `HttpError` and the status and headers of a
 * `Response` travel as fields. The body of a `Response` stays behind, since a static build only reports it. One without
 * a status, as from `Response.error()`, travels as an error: the main thread could not make it again.
 * Without the status a page that throws `HttpError.NotFound()` would reach the main thread as a plain error and render as a 500.
 */
export function toLitStaticRenderErrorMessage(error: unknown, id?: string): LitStaticRenderWorkerErrorMessage {
	if (error instanceof Response) {
		if (error.status === 0) return { type: 'error', id, message: 'The Page threw a Response without a status' };
		const response = { status: error.status, headers: [...error.headers] };
		return { type: 'error', id, message: `The Page answered with status ${error.status}`, response };
	}
	if (!(error instanceof Error)) {
		return { type: 'error', id, message: String(error) };
	}

	const { message, name, stack } = error;
	return {
		type: 'error',
		id,
		message,
		name,
		stack,
		status: error instanceof HttpError ? error.status : undefined,
	};
}

/**
 * Rebuilds what a Lit worker reported: a thrown `Response`, or an error, as an `HttpError` when it carried a status.
 *
 * @remarks
 * The worker-side name, message and stack are kept on `cause` because the rebuilt error's own stack points at the
 * message handler, not at the page that threw.
 */
export function fromLitStaticRenderErrorMessage(message: LitStaticRenderWorkerErrorMessage): Error | Response {
	if (message.response) return new Response(null, message.response);
	const error =
		message.status === undefined ? new Error(message.message) : new HttpError(message.status, message.message);
	error.cause = { name: message.name, message: message.message, stack: message.stack };
	return error;
}

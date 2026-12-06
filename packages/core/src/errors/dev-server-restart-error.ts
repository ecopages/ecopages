import { HttpError } from './http-error.ts';

/** Identifies a graph restart so callers can abort a render without treating it as a module failure. */
export class DevServerRestartError extends HttpError {
	constructor(reason: string) {
		super(503, `The dev server is restarting (${reason}); reload the page.`);
	}

	/**
	 * @remarks
	 * `Retry-After` tells a tab that waits to reload, through the recovery script, that this server is stopping and the
	 * next one will answer; the CLI supervisor's error page, also a 503, does not send it.
	 */
	override toResponse(): Response {
		const response = super.toResponse();
		response.headers.set('Retry-After', '1');
		return response;
	}
}

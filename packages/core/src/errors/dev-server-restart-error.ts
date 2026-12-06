import { HttpError } from './http-error.ts';

/** Identifies a graph restart so callers can abort a render without treating it as a module failure. */
export class DevServerRestartError extends HttpError {
	constructor(reason: string) {
		super(503, `The dev server is restarting (${reason}); reload the page.`);
	}
}

/**
 * @remarks
 * Transports normalize a client disconnect to this error so the request pipeline can distinguish it
 * from a failed handler or an invalid request body.
 */
export class ClientAbortError extends Error {
	constructor() {
		super('Client closed the request');
		this.name = 'ClientAbortError';
	}
}

export function isClientAbortError(error: unknown): error is ClientAbortError {
	return error instanceof ClientAbortError;
}

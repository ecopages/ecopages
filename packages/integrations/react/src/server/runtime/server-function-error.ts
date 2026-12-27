import type { RequestValidationIssue } from '@ecopages/core';
import type { HttpErrorDetails } from '@ecopages/core/errors';

/** Why a call to a server function failed, as the browser sees it. */
export class ServerFunctionError extends Error {
	/** The HTTP status of the answer: 400 invalid input, 403 refused, 404 unknown, 413 too large, 504 too slow. */
	readonly status: number;
	/** What the input schema refused, with status 400. */
	readonly issues: readonly RequestValidationIssue[];
	/** The `details` of the `HttpError` the handler threw. */
	readonly details?: HttpErrorDetails;

	constructor(
		message: string,
		status: number,
		issues: readonly RequestValidationIssue[] = [],
		details?: HttpErrorDetails,
	) {
		super(message);
		this.name = 'ServerFunctionError';
		this.status = status;
		this.issues = issues;
		this.details = details;
	}
}

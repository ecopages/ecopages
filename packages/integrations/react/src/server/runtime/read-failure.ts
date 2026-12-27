import type { RequestValidationIssue } from '@ecopages/core';
import type { HttpErrorDetails } from '@ecopages/core/errors';
import { describeTarget } from './describe-target.ts';
import { ServerFunctionError } from './server-function-error.ts';

type ErrorBody = { error?: unknown; issues?: readonly RequestValidationIssue[]; details?: HttpErrorDetails };

/** The error of an answer that is no answer of a server function, such as the page a proxy redirected the call to. */
export function describeForeignAnswer(name: string, response: Response): ServerFunctionError {
	const problem = response.redirected
		? `The call was redirected to ${describeTarget(response.url, location.origin)}`
		: `The answer is ${response.headers.get('content-type') ?? 'empty'}, not the answer of a server function`;
	return new ServerFunctionError(`${name}: ${problem}`, response.status);
}

/** The error of an answer that refused or failed a call to `name`. */
export async function readFailure(name: string, response: Response): Promise<ServerFunctionError> {
	const body = (await response.json().catch(() => ({}))) as ErrorBody;
	const reason = typeof body.error === 'string' ? body.error : 'The server failed';
	return new ServerFunctionError(`${name}: ${reason}`, response.status, body.issues, body.details);
}

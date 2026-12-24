/** The `Server-Timing` entry of a document whose nonce belongs to a report-only policy and to no enforced one. */
export const REPORT_ONLY_POLICY_TIMING = 'eco-csp-report-only';

/**
 * Returns the nonces the `Content-Security-Policy` of a response allows tags by.
 *
 * @remarks
 * Core gives every tag it writes one nonce, but a policy can name more, such as one of a middleware around it.
 */
export function readPolicyNonces(headers: Headers): string[] {
	return findNonces(headers.get('Content-Security-Policy'));
}

/** Returns the nonces of the `Content-Security-Policy-Report-Only` of a response, which reports tags and blocks none. */
export function readReportOnlyNonces(headers: Headers): string[] {
	return findNonces(headers.get('Content-Security-Policy-Report-Only'));
}

function findNonces(policy: string | null): string[] {
	return Array.from((policy ?? '').matchAll(/'nonce-([A-Za-z0-9+/_-]+={0,2})'/g), ([, nonce]) => nonce!);
}

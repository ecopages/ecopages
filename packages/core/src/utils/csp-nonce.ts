/** The `Server-Timing` entry of a document whose nonce belongs to a report-only policy and to no enforced one. */
export const REPORT_ONLY_POLICY_TIMING = 'eco-csp-report-only';

/**
 * Returns the nonce the `Content-Security-Policy` of a response allows tags by, or `undefined` when it names none.
 *
 * @remarks
 * Core gives every tag of a document one nonce, so the first the policy names is that one.
 */
export function readPolicyNonce(headers: Headers): string | undefined {
	return findNonce(headers.get('Content-Security-Policy'));
}

/** Returns the nonce of the `Content-Security-Policy-Report-Only` of a response, which reports tags and blocks none. */
export function readReportOnlyNonce(headers: Headers): string | undefined {
	return findNonce(headers.get('Content-Security-Policy-Report-Only'));
}

function findNonce(policy: string | null): string | undefined {
	return /'nonce-([A-Za-z0-9+/_-]+={0,2})'/.exec(policy ?? '')?.[1];
}

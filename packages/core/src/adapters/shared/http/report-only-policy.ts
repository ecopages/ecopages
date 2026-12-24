import { readPolicyNonce, readReportOnlyNonce, REPORT_ONLY_POLICY_TIMING } from '../../../utils/csp-nonce.ts';

/**
 * Tells the client routers that the nonce of a document belongs to a policy that only reports.
 *
 * @remarks
 * A script cannot read the headers of its document, and a report-only policy puts a nonce on the tags as an enforced
 * one does. The browser hands `Server-Timing` entries to scripts, so such a document gets one named
 * {@link REPORT_ONLY_POLICY_TIMING}; every other response is returned as it is. It runs on the final headers, since
 * middleware and the `headers` option write policies.
 */
export function announceReportOnlyPolicy(response: Response): Response {
	if (readReportOnlyNonce(response.headers) === undefined || readPolicyNonce(response.headers) !== undefined) {
		return response;
	}
	if (!response.headers.get('Content-Type')?.includes('text/html')) return response;
	const headers = new Headers(response.headers);
	headers.append('Server-Timing', REPORT_ONLY_POLICY_TIMING);
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

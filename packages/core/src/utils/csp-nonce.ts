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

/**
 * Whether no policy of a response refuses or reports an inline script that carries `nonce`: each one with a
 * directive that governs script elements names it there. A response without a policy, or with only policies that
 * have no such directive, such as `frame-ancestors 'none'`, allows the script.
 */
export function allowsInlineScript(headers: Headers, nonce: string | undefined): boolean {
	const policies = ['Content-Security-Policy', 'Content-Security-Policy-Report-Only'].flatMap(
		(name) => headers.get(name)?.split(',') ?? [],
	);
	return policies.every((policy) => {
		const sources = scriptSources(policy);
		return sources === undefined || (nonce !== undefined && sources.includes(`'nonce-${nonce}'`));
	});
}

/** The sources of the first of `script-src-elem`, `script-src` and `default-src` that `policy` names. */
function scriptSources(policy: string): string[] | undefined {
	const directives = new Map<string, string[]>();
	for (const directive of policy.split(';')) {
		const [name, ...sources] = directive.trim().split(/\s+/);
		if (!directives.has(name!.toLowerCase())) directives.set(name!.toLowerCase(), sources);
	}
	return directives.get('script-src-elem') ?? directives.get('script-src') ?? directives.get('default-src');
}

function findNonces(policy: string | null): string[] {
	return Array.from((policy ?? '').matchAll(/'nonce-([A-Za-z0-9+/_-]+={0,2})'/g), ([, nonce]) => nonce!);
}

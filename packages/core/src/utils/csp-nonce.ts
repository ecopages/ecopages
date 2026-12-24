/**
 * Returns the nonce the `Content-Security-Policy` of a response allows tags by, or `undefined` when it names none.
 *
 * @remarks
 * Core gives every tag of a document one nonce, so the first the policy names is that one.
 */
export function readPolicyNonce(headers: Headers): string | undefined {
	return /'nonce-([A-Za-z0-9+/_-]+={0,2})'/.exec(headers.get('Content-Security-Policy') ?? '')?.[1];
}

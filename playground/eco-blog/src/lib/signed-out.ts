/**
 * Whether `response` is the login page, where the admin endpoints send a request whose session has expired.
 *
 * @remarks
 * `fetch` follows that redirect, so the answer is a 200 and says nothing else about the session.
 */
export function isSignedOut(response: Response): boolean {
	return response.redirected && new URL(response.url).pathname.startsWith('/login');
}

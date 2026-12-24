/**
 * The CSP nonce of the live document, for the tags the browser adds to it.
 * @module
 */

import { readPolicyNonces, readReportOnlyNonces, REPORT_ONLY_POLICY_TIMING } from '../utils/csp-nonce.ts';

/**
 * Returns the CSP nonce the server rendered the live document with, or `undefined` without one.
 *
 * @remarks
 * Core puts it on every tag it writes. A browser hides the `nonce` attribute of a connected element, so only the
 * property holds the value.
 */
export function getDocumentNonce(): string | undefined {
	return document.querySelector<HTMLElement>('script[nonce], link[nonce], style[nonce]')?.nonce || undefined;
}

/** Allows a tag a script made under the policy of the live document. Call it before the tag is inserted. */
export function applyDocumentNonce(element: HTMLElement): void {
	const nonce = getDocumentNonce();
	if (nonce) element.nonce = nonce;
}

/**
 * Whether the nonce of the live document belongs to a policy that only reports, as its server said in `Server-Timing`
 * (`announceReportOnlyPolicy`).
 *
 * @remarks
 * The browser gives the entries of the load that made the document, while it streams and after it came back from the
 * back/forward cache. A browser may give none on plain HTTP.
 */
function hasReportOnlyPolicy(): boolean {
	const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
	return navigation?.serverTiming?.some(({ name }) => name === REPORT_ONLY_POLICY_TIMING) ?? false;
}

/**
 * Gives the tags of a fetched document the nonce of the live one, whose policy stays in force after a client navigation.
 *
 * @remarks
 * Only a tag that carries the nonce one of the response's own policies names changes, so markup without it, such as
 * injected content, gains nothing. A page whose tags carry none, such as a static page with the header added in front
 * of it, needs no change.
 *
 * @returns The HTML to use, or `null` when the page needs a document of its own: when the tags of only one of the two
 * carry a nonce, so the live policy would block them or the page would lose its own, and when the page enforces the
 * policy of its nonce while the live document only reports.
 */
export function adoptDocumentNonce(html: string, headers: Headers): string | null {
	const current = getDocumentNonce();
	const isOnTags = (nonce: string) => html.includes(` nonce="${nonce}"`);
	const enforced = readPolicyNonces(headers).filter(isOnTags);
	const incoming = new Set([...enforced, ...readReportOnlyNonces(headers).filter(isOnTags)]);
	if ((current === undefined) !== (incoming.size === 0)) return null;
	if (enforced.length > 0 && hasReportOnlyPolicy()) return null;
	let adopted = html;
	for (const nonce of incoming) adopted = adopted.replaceAll(` nonce="${nonce}"`, ` nonce="${current}"`);
	return adopted;
}

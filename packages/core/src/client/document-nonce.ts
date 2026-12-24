/**
 * The CSP nonce of the live document, for the tags the browser adds to it.
 * @module
 */

import { readPolicyNonce, readReportOnlyNonce } from '../utils/csp-nonce.ts';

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

let enforcesNonce: Promise<boolean> | undefined;

/**
 * Whether the live document runs under an enforced policy with a nonce.
 *
 * @remarks
 * A script cannot read the headers of its own document, and tags do not tell: a report-only policy puts a nonce on them
 * too, and a static page behind a proxy that adds the header has none. The first page with such a policy therefore asks
 * the server once, with a `HEAD` request for the URL the document was loaded from. A request that fails counts as no
 * policy.
 */
function enforcesPolicyNonce(): Promise<boolean> {
	enforcesNonce ??= readLoadedPolicy();
	return enforcesNonce;
}

async function readLoadedPolicy(): Promise<boolean> {
	const [navigation] = performance.getEntriesByType('navigation');
	try {
		const response = await fetch(navigation?.name ?? location.href, {
			method: 'HEAD',
			headers: { Accept: 'text/html' },
		});
		return response.ok && readPolicyNonce(response.headers) !== undefined;
	} catch {
		return false;
	}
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
 * carry a nonce, so the live policy would block them or the page would lose its own, and when the page enforces a
 * policy with a nonce that the live document does not enforce.
 */
export async function adoptDocumentNonce(html: string, headers: Headers): Promise<string | null> {
	const current = getDocumentNonce();
	const enforced = readPolicyNonce(headers);
	const incoming = [enforced, readReportOnlyNonce(headers)].find(
		(nonce) => nonce && html.includes(` nonce="${nonce}"`),
	);
	if ((current === undefined) !== (incoming === undefined)) return null;
	if (enforced !== undefined && !(await enforcesPolicyNonce())) return null;
	if (incoming === undefined) return html;
	return html.replaceAll(` nonce="${incoming}"`, ` nonce="${current}"`);
}

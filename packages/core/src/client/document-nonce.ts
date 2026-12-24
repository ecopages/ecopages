/**
 * The CSP nonce of the live document, for the tags the browser adds to it.
 * @module
 */

import { readPolicyNonce } from '../utils/csp-nonce.ts';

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
 * Gives the tags of a fetched document the nonce of the live one, whose policy stays in force after a client navigation.
 *
 * @remarks
 * Only a tag that carries the nonce the response's own policy names changes, so markup without it, such as injected
 * content, gains nothing.
 *
 * @returns The HTML to use, or `null` when only one of the two documents has a policy with a nonce: the page would then
 * lose its policy or run under one that blocks its tags, so it needs a document of its own.
 */
export function adoptDocumentNonce(html: string, headers: Headers): string | null {
	const current = getDocumentNonce();
	const incoming = readPolicyNonce(headers);
	if (current === undefined || incoming === undefined) return current === incoming ? html : null;
	return html.replaceAll(` nonce="${incoming}"`, ` nonce="${current}"`);
}

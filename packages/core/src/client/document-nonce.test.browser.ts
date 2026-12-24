import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { REPORT_ONLY_POLICY_TIMING } from '../utils/csp-nonce.ts';
import { adoptDocumentNonce } from './document-nonce.ts';

afterEach(() => {
	vi.restoreAllMocks();
});

const nonceOf = (nonce: string) => `script-src 'self' 'nonce-${nonce}'`;
const enforced = (nonce: string) => new Headers({ 'Content-Security-Policy': nonceOf(nonce) });
const reported = (nonce: string) => new Headers({ 'Content-Security-Policy-Report-Only': nonceOf(nonce) });

const page = (nonce?: string) =>
	`<script${nonce ? ` nonce="${nonce}"` : ''} src="/a.js"></script><script>injected</script>`;

/** Puts a tag with a nonce in the live document, which the server loaded with the `Server-Timing` entries `timing`. */
function openDocumentWithNonce(timing: string[] = []): void {
	const script = document.createElement('script');
	script.setAttribute('nonce', 'live');
	document.head.append(script);
	onTestFinished(() => script.remove());
	const navigation = { serverTiming: timing.map((name) => ({ name })) };
	vi.spyOn(performance, 'getEntriesByType').mockReturnValue([navigation as unknown as PerformanceEntry]);
}

describe('adoptDocumentNonce', () => {
	it('gives the page the nonce of a live document that enforces its policy', () => {
		openDocumentWithNonce(['db']);

		expect(adoptDocumentNonce(page('next'), enforced('next'))).toBe(page('live'));
		expect(adoptDocumentNonce(page('next'), reported('next'))).toBe(page('live'));
	});

	it('keeps the page in place when both documents have a policy that only reports', () => {
		openDocumentWithNonce([REPORT_ONLY_POLICY_TIMING]);

		expect(adoptDocumentNonce(page('next'), reported('next'))).toBe(page('live'));
	});

	it('asks for a new document for a page that enforces what the live document only reports', () => {
		openDocumentWithNonce(['db', REPORT_ONLY_POLICY_TIMING]);

		expect(adoptDocumentNonce(page('next'), enforced('next'))).toBeNull();
		const both = enforced('next');
		both.set('Content-Security-Policy-Report-Only', nonceOf('next'));
		expect(adoptDocumentNonce(page('next'), both)).toBeNull();
	});

	it('keeps static pages whose tags have no nonce in place, whatever header is added in front of them', () => {
		expect(adoptDocumentNonce(page(), enforced('next'))).toBe(page());
		expect(adoptDocumentNonce(page(), reported('next'))).toBe(page());
	});

	it('asks for a new document when the tags of only one of the two have a nonce', () => {
		expect(adoptDocumentNonce(page('next'), enforced('next'))).toBeNull();
		openDocumentWithNonce();
		expect(adoptDocumentNonce(page(), enforced('next'))).toBeNull();
	});

	it('takes the nonce on the tags when the policy names another one first', () => {
		const policy = new Headers({ 'Content-Security-Policy': "script-src 'nonce-outer' 'nonce-next'" });

		expect(adoptDocumentNonce(page('next'), policy)).toBeNull();
		openDocumentWithNonce();
		expect(adoptDocumentNonce(page('next'), policy)).toBe(page('live'));
	});

	it('leaves a nonce no policy of the page names as it is, since the page did not give it', () => {
		openDocumentWithNonce();
		const guess = '<script nonce="guess"></script>';

		expect(adoptDocumentNonce(`${page('next')}${guess}`, enforced('next'))).toBe(`${page('live')}${guess}`);
	});
});

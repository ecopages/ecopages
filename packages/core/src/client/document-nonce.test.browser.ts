import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

afterEach(() => {
	vi.unstubAllGlobals();
});

let copies = 0;

/** Loads the module as a new document does, since it asks for the policy of its document once. */
async function loadForNewDocument(): Promise<typeof import('./document-nonce.ts')> {
	copies += 1;
	return await import(/* @vite-ignore */ `./document-nonce.ts?document=${copies}`);
}

type Policy = Record<string, string>;
const enforced = (nonce: string): Policy => ({ 'Content-Security-Policy': `script-src 'self' 'nonce-${nonce}'` });
const reported = (nonce: string): Policy => ({
	'Content-Security-Policy-Report-Only': `script-src 'self' 'nonce-${nonce}'`,
});

const page = (nonce?: string) =>
	`<script${nonce ? ` nonce="${nonce}"` : ''} src="/a.js"></script><script>injected</script>`;

/** Puts a tag with `nonce` in the live document, and answers a request for that document with the headers `policy`. */
function openDocument({ nonce, policy }: { nonce?: string; policy: Policy }) {
	if (nonce) {
		const script = document.createElement('script');
		script.setAttribute('nonce', nonce);
		document.head.append(script);
		onTestFinished(() => script.remove());
	}
	const request = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { headers: policy }));
	vi.stubGlobal('fetch', request);
	return request;
}

describe('adoptDocumentNonce', () => {
	it('keeps the page in place when both documents have a report-only policy, without a request', async () => {
		const request = openDocument({ nonce: 'live', policy: reported('live') });
		const { adoptDocumentNonce } = await loadForNewDocument();

		expect(await adoptDocumentNonce(page('next'), new Headers(reported('next')))).toBe(page('live'));
		expect(request).not.toHaveBeenCalled();
	});

	it('keeps static pages whose tags have no nonce in place when both have the header, and asks once', async () => {
		const request = openDocument({ policy: enforced('live') });
		const { adoptDocumentNonce } = await loadForNewDocument();

		expect(await adoptDocumentNonce(page(), new Headers(enforced('next')))).toBe(page());
		expect(await adoptDocumentNonce(page(), new Headers(enforced('other')))).toBe(page());
		expect(request).toHaveBeenCalledOnce();
		expect(request.mock.calls[0]![1].method).toBe('HEAD');
	});

	it.each([
		['has no policy', {}],
		['only reports', reported('live')],
	])('asks for a new document for a static page with the header when the live one %s', async (_name, policy) => {
		openDocument({ policy });
		const { adoptDocumentNonce } = await loadForNewDocument();

		expect(await adoptDocumentNonce(page(), new Headers(enforced('next')))).toBeNull();
	});

	it('asks for a new document for a page that enforces what the live document only reports', async () => {
		openDocument({ nonce: 'live', policy: reported('live') });
		const { adoptDocumentNonce } = await loadForNewDocument();

		expect(await adoptDocumentNonce(page('next'), new Headers(enforced('next')))).toBeNull();
	});

	it('asks for a new document when the policy of the live one cannot be read', async () => {
		vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
		const { adoptDocumentNonce } = await loadForNewDocument();

		expect(await adoptDocumentNonce(page(), new Headers(enforced('next')))).toBeNull();
	});

	it('leaves a nonce no policy of the page names as it is, since the page did not give it', async () => {
		openDocument({ nonce: 'live', policy: enforced('live') });
		const { adoptDocumentNonce } = await loadForNewDocument();
		const html = `${page('next')}<script nonce="guess"></script>`;

		expect(await adoptDocumentNonce(html, new Headers(enforced('next')))).toBe(
			`${page('live')}<script nonce="guess"></script>`,
		);
	});
});

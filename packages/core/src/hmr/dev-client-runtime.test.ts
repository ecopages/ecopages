import { describe, expect, it, vi } from 'vitest';
import { injectDevClientRuntimes, StaleDocumentError } from './dev-client-runtime.ts';
import { createDevRecoveryScript } from './dev-recovery-script.ts';

const isVendorOutput = (pathname: string) => pathname.startsWith('/assets/vendors/');
const isRetiredVendorOutput = () => false;
const runtimes = {
	snapshot: { version: 'new.1', reset: 0 },
	urls: ['/assets/vendors/hmr.js?g=old.0', '/assets/vendors/toolbar.js'],
};
const resolveRuntimes = async () => runtimes;
const isCurrentSnapshot = () => true;

describe('injectDevClientRuntimes', () => {
	it('adds the version, the recovery script and each runtime at the start of the head, and the version on every URL', async () => {
		const html =
			'<html><head><title>x</title><script type="module" src="/assets/vendors/a.js?g=old.0"></script></head></html>';

		const document = await (
			await injectDevClientRuntimes(new Response(html), {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document).toContain(
			`<head><meta name="eco-browser-build" content="new.1" data-eco-dev><meta name="eco-dev-change" content="0" data-eco-dev><script data-eco-script-id="eco-dev-recovery" data-eco-dev>${createDevRecoveryScript()}</script><script type="module" src="/assets/vendors/hmr.js?g=new.1" blocking="render" data-eco-dev></script><script type="module" src="/assets/vendors/toolbar.js?g=new.1" blocking="render" data-eco-dev></script><title>`,
		);
		expect(document).toContain('src="/assets/vendors/a.js?g=new.1"');
		expect(document).not.toContain('old.0');
	});

	it.each([
		{ status: 200, failed: false },
		{ status: 404, failed: false },
		{ status: 500, failed: true },
	])('marks a $status document as failed: $failed', async ({ status, failed }) => {
		const document = await (
			await injectDevClientRuntimes(new Response('<html><head></head></html>', { status }), {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document.includes('<meta name="eco-dev-failed" content="" data-eco-dev>')).toBe(failed);
	});

	it('gives its scripts the nonce of the policy the response carries, beside the attribute that blocks rendering', async () => {
		const response = new Response('<html><head></head></html>', {
			headers: { 'Content-Security-Policy': "script-src 'nonce-YWJj' 'strict-dynamic'" },
		});

		const document = await (
			await injectDevClientRuntimes(response, {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		const scripts = document.match(/<script (?:data-eco|type="module")[^>]*>/g)!;
		expect(scripts).toHaveLength(3);
		for (const script of scripts) expect(script).toContain(' nonce="YWJj"');
		expect(scripts.map((script) => script.includes(' blocking="render"'))).toEqual([false, true, true]);
	});

	const inject = async (html: string, headers: [string, string][] = [], hasConfiguredPolicy = false) =>
		await (
			await injectDevClientRuntimes(new Response(html, { headers }), {
				change: 0,
				hasConfiguredPolicy,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

	const enforced = (policy: string): [string, string] => ['Content-Security-Policy', policy];
	const reportOnly = (policy: string): [string, string] => ['Content-Security-Policy-Report-Only', policy];
	const metaPolicy = `<meta http-equiv="Content-Security-Policy" content="script-src 'self'">`;

	it.each<[string, [string, string][]]>([
		['no policy', []],
		['a policy that names the nonce in script-src', [enforced("script-src 'self' 'nonce-YWJj'")]],
		['a policy that names the nonce in default-src alone', [enforced("default-src 'nonce-YWJj'")]],
		[
			'a policy whose script-src-elem names the nonce',
			[enforced("script-src 'self'; script-src-elem 'nonce-YWJj'")],
		],
		[
			'an enforced and a report-only policy that both name the nonce',
			[enforced("script-src 'nonce-YWJj'"), reportOnly("script-src 'nonce-YWJj'")],
		],
		['a policy that governs no script', [enforced("frame-ancestors 'none'")]],
		[
			'an enforced policy that names the nonce beside a report-only one that governs no script',
			[enforced("script-src 'nonce-YWJj'"), reportOnly("frame-ancestors 'none'")],
		],
	])('writes the recovery script inline under %s', async (_name, headers) => {
		const document = await inject('<html><head></head></html>', headers);

		expect(document).toContain('<script data-eco-script-id="eco-dev-recovery" data-eco-dev');
		expect(document).not.toContain('@recover.js');
	});

	it('writes the recovery script inline before a meta policy of the head, which it does not apply to', async () => {
		const document = await inject(`<html><head>${metaPolicy}</head></html>`);

		expect(document).toContain('<script data-eco-script-id="eco-dev-recovery" data-eco-dev>');
		expect(document).not.toContain('@recover.js');
	});

	it.each<[string, string, [string, string][], boolean]>([
		['a response policy without a nonce', '<head></head>', [enforced("script-src 'self'")], false],
		[
			'a policy whose nonce is for styles only',
			'<head></head>',
			[enforced("script-src 'self'; style-src 'nonce-YWJj'")],
			false,
		],
		[
			'two policies of which one does not name the nonce',
			'<head></head>',
			[enforced("script-src 'nonce-YWJj'"), enforced("script-src 'self'")],
			false,
		],
		[
			'a policy whose script-src-elem does not name the nonce',
			'<head></head>',
			[enforced("script-src 'nonce-YWJj'; script-src-elem 'self'")],
			false,
		],
		[
			'a report-only policy without the nonce beside an enforced one with it',
			'<head></head>',
			[enforced("script-src 'nonce-YWJj'"), reportOnly("script-src 'self'")],
			false,
		],
		['a report-only policy alone', '<head></head>', [reportOnly("script-src 'nonce-YWJj'")], false],
		['a meta policy of a document without a head', `<body>${metaPolicy}</body>`, [], false],
		['a policy the app configures, which the response does not carry yet', '<head></head>', [], true],
	])(
		'loads the recovery script from the server under %s, which would refuse it inline',
		async (_name, content, headers, hasConfiguredPolicy) => {
			const document = await inject(`<html>${content}</html>`, headers, hasConfiguredPolicy);

			expect(document).toContain(
				'<script src="/assets/__eco_dev__/@recover.js?g=new.1" data-eco-script-id="eco-dev-recovery" data-eco-dev',
			);
		},
	);

	it('changes a document once, however many development layers it passes through', async () => {
		const resolve = vi.fn(resolveRuntimes);
		const html = '<html><head></head></html>';
		const once = await (
			await injectDevClientRuntimes(new Response(html), {
				change: 0,
				resolveRuntimes: resolve,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		const twice = await (
			await injectDevClientRuntimes(new Response(once), {
				change: 0,
				resolveRuntimes: resolve,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(twice).toBe(once);
		expect(resolve).toHaveBeenCalledTimes(1);
		expect(twice.match(/<meta name="eco-browser-build"/gu)).toHaveLength(1);
	});

	it('injects into a page whose text mentions the marker attribute, which no element carries', async () => {
		const html =
			'<html><head></head><body><p>Add <code>data-eco-dev</code> to a tag, as in &lt;meta data-eco-dev&gt;.</p></body></html>';

		const document = await (
			await injectDevClientRuntimes(new Response(html), {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document).toContain('<meta name="eco-browser-build" content="new.1" data-eco-dev>');
		expect(document).toContain('eco-dev-recovery');
	});

	it('leaves a document alone that already carries the marker on its meta element', async () => {
		const html = '<html><head><meta name="eco-browser-build" content="old.0" data-eco-dev></head></html>';

		const document = await (
			await injectDevClientRuntimes(new Response(html), {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document).toBe(html);
	});

	it('resolves the runtimes once the body is read, and names the version of that snapshot', async () => {
		let version = 'first.0';
		const body = new ReadableStream<string>({
			start(controller) {
				controller.enqueue('<html><head></head><body>');
				queueMicrotask(() => {
					version = 'second.1';
					controller.enqueue('<script src="/assets/__eco_dev__/page.js"></script></body></html>');
					controller.close();
				});
			},
		}).pipeThrough(new TextEncoderStream());

		const response = await injectDevClientRuntimes(new Response(body), {
			change: 0,
			resolveRuntimes: async () => ({ snapshot: { version, reset: 0 }, urls: [] }),
			isCurrentSnapshot,
			isVendorOutput,
			isRetiredVendorOutput,
		});

		const document = await response.text();
		expect(document).toContain('content="second.1"');
		expect(document).toContain('/assets/__eco_dev__/page.js?g=second.1');
	});

	it('returns a document unchanged when there are no runtimes to load', async () => {
		const html = '<html><head></head></html>';

		const response = await injectDevClientRuntimes(new Response(html), {
			change: 0,
			resolveRuntimes: async () => undefined,
			isCurrentSnapshot,
			isVendorOutput,
			isRetiredVendorOutput,
		});

		expect(await response.text()).toBe(html);
	});

	it('returns a response without a body as it is', async () => {
		const response = new Response(null, { status: 304 });

		expect(
			await injectDevClientRuntimes(response, {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			}),
		).toBe(response);
	});

	it('injects into a document whose comment, script text or attribute value spells out the marker meta', async () => {
		const html =
			'<html><head><!-- <meta data-eco-dev> --><script>const marker = "<meta data-eco-dev>";</script></head><body data-note="<meta data-eco-dev>"></body></html>';

		const document = await (
			await injectDevClientRuntimes(new Response(html), {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document).toContain('<head><meta name="eco-browser-build" content="new.1" data-eco-dev>');
	});

	it('refuses a document, and resolves nothing again, when the graph moved after its runtimes were resolved', async () => {
		const resolve = vi.fn(async () => runtimes);

		await expect(
			injectDevClientRuntimes(new Response('<html><head></head></html>'), {
				change: 0,
				resolveRuntimes: resolve,
				isCurrentSnapshot: () => false,
				isVendorOutput,
				isRetiredVendorOutput,
			}),
		).rejects.toBeInstanceOf(StaleDocumentError);
		expect(resolve).toHaveBeenCalledTimes(1);
	});

	it('refuses a document that loads a vendor file the graph no longer holds, instead of stamping the current version beside it', async () => {
		const html =
			'<html><head><script type="module" src="/assets/vendors/moved.00000000.js"></script></head></html>';

		await expect(
			injectDevClientRuntimes(new Response(html), {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput: (pathname) => pathname === '/assets/vendors/hmr.js',
				isRetiredVendorOutput: (pathname) => pathname === '/assets/vendors/moved.00000000.js',
			}),
		).rejects.toBeInstanceOf(StaleDocumentError);
	});

	it('refuses a document whose HMR client is a vendor entry an install retired, as it refuses one in the body', async () => {
		await expect(
			injectDevClientRuntimes(new Response('<html><head></head></html>'), {
				change: 0,
				resolveRuntimes: async () => ({
					snapshot: { version: 'new.1', reset: 1 },
					urls: ['/assets/vendors/hmr.00000000.js?g=old.0'],
				}),
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput: (pathname) => pathname === '/assets/vendors/hmr.00000000.js',
			}),
		).rejects.toBeInstanceOf(StaleDocumentError);
	});

	it('refuses a document whose inline script imports a vendor file the graph no longer holds', async () => {
		const html =
			'<html><head><script type="module">import "/assets/vendors/moved.00000000.js";</script></head></html>';

		await expect(
			injectDevClientRuntimes(new Response(html), {
				change: 0,
				resolveRuntimes,
				isCurrentSnapshot,
				isVendorOutput,
				isRetiredVendorOutput: (pathname) => pathname === '/assets/vendors/moved.00000000.js',
			}),
		).rejects.toBeInstanceOf(StaleDocumentError);
	});
});

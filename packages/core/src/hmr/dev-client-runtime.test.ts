import { describe, expect, it } from 'vitest';
import { injectDevClientRuntimes } from './dev-client-runtime.ts';

const isVendorOutput = (pathname: string) => pathname.startsWith('/assets/vendors/');

describe('injectDevClientRuntimes', () => {
	it('replaces the build meta of a document with the version it ends at, and names it on every URL', async () => {
		const html =
			'<html><head><meta name="eco-browser-build" content="old.0"><script type="module" src="/assets/vendors/a.js?g=old.0"></script></head></html>';

		const response = await injectDevClientRuntimes(new Response(html), ['/assets/vendors/hmr.js'], {
			getBrowserBuildId: () => 'new.1',
			isVendorOutput,
		});

		const document = await response.text();
		expect(document.match(/eco-browser-build/gu)).toHaveLength(1);
		expect(document).toContain('<meta name="eco-browser-build" content="new.1">');
		expect(document).not.toContain('old.0');
		expect(document).toContain('src="/assets/vendors/a.js?g=new.1"');
		expect(document).toContain('src="/assets/vendors/hmr.js?g=new.1"');
	});

	it('reads the version after the body is read, so a graph that moved meanwhile names one version in the document', async () => {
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

		const response = await injectDevClientRuntimes(new Response(body), [], {
			getBrowserBuildId: () => version,
			isVendorOutput,
		});

		const document = await response.text();
		expect(document).toContain('content="second.1"');
		expect(document).toContain('/assets/__eco_dev__/page.js?g=second.1');
	});
});

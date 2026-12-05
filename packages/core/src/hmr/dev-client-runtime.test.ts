import { describe, expect, it, vi } from 'vitest';
import { injectDevClientRuntimes, RetiredVendorUrlError } from './dev-client-runtime.ts';

const isVendorOutput = (pathname: string) => pathname.startsWith('/assets/vendors/');
const isRetiredVendorOutput = () => false;
const runtimes = { version: 'new.1', urls: ['/assets/vendors/hmr.js?g=old.0', '/assets/vendors/toolbar.js'] };
const resolveRuntimes = async () => runtimes;
const currentVersion = () => runtimes.version;

describe('injectDevClientRuntimes', () => {
	it('names the version, the recovery script and each runtime at the start of the head, and the version on every URL', async () => {
		const html =
			'<html><head><title>x</title><script type="module" src="/assets/vendors/a.js?g=old.0"></script></head></html>';

		const document = await (
			await injectDevClientRuntimes(new Response(html), {
				resolveRuntimes,
				currentVersion,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document).toContain(
			'<head><meta name="eco-browser-build" content="new.1" data-eco-dev><script src="/assets/__eco_dev__/@recover.js?g=new.1" data-eco-dev></script><script type="module" src="/assets/vendors/hmr.js?g=new.1" data-eco-dev></script><script type="module" src="/assets/vendors/toolbar.js?g=new.1" data-eco-dev></script><title>',
		);
		expect(document).toContain('src="/assets/vendors/a.js?g=new.1"');
		expect(document).not.toContain('old.0');
	});

	it('changes a document once, however many development layers it passes through', async () => {
		const resolve = vi.fn(resolveRuntimes);
		const html = '<html><head></head></html>';
		const once = await (
			await injectDevClientRuntimes(new Response(html), {
				resolveRuntimes: resolve,
				currentVersion,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		const twice = await (
			await injectDevClientRuntimes(new Response(once), {
				resolveRuntimes: resolve,
				currentVersion,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(twice).toBe(once);
		expect(resolve).toHaveBeenCalledTimes(1);
		expect(twice.match(/eco-browser-build/gu)).toHaveLength(1);
	});

	it('injects into a page whose text mentions the marker attribute, which no element carries', async () => {
		const html =
			'<html><head></head><body><p>Add <code>data-eco-dev</code> to a tag, as in &lt;meta data-eco-dev&gt;.</p></body></html>';

		const document = await (
			await injectDevClientRuntimes(new Response(html), {
				resolveRuntimes,
				currentVersion,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document).toContain('<meta name="eco-browser-build" content="new.1" data-eco-dev>');
		expect(document).toContain('@recover.js?g=new.1');
	});

	it('leaves a document alone that already carries the marker on its meta element', async () => {
		const html = '<html><head><meta name="eco-browser-build" content="old.0" data-eco-dev></head></html>';

		const document = await (
			await injectDevClientRuntimes(new Response(html), {
				resolveRuntimes,
				currentVersion,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document).toBe(html);
	});

	it('resolves the runtimes and the version once the body is read, so a graph that moved meanwhile names one version', async () => {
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
			resolveRuntimes: async () => ({ version, urls: [] }),
			currentVersion: () => version,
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
			resolveRuntimes: async () => undefined,
			currentVersion,
			isVendorOutput,
			isRetiredVendorOutput,
		});

		expect(await response.text()).toBe(html);
	});

	it('returns a response without a body as it is', async () => {
		const response = new Response(null, { status: 304 });

		expect(
			await injectDevClientRuntimes(response, {
				resolveRuntimes,
				currentVersion,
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
				resolveRuntimes,
				currentVersion,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(document).toContain('<head><meta name="eco-browser-build" content="new.1" data-eco-dev>');
	});

	it('resolves the runtimes again while the vendor graph moved after they were resolved', async () => {
		let version = 'first.0';
		const resolve = vi.fn(async () => {
			const resolved = { version, urls: [] };
			version = 'second.1';
			return resolved;
		});

		const document = await (
			await injectDevClientRuntimes(new Response('<html><head></head></html>'), {
				resolveRuntimes: resolve,
				currentVersion: () => version,
				isVendorOutput,
				isRetiredVendorOutput,
			})
		).text();

		expect(resolve).toHaveBeenCalledTimes(2);
		expect(document).toContain('content="second.1"');
	});

	it('refuses a document that loads a vendor file the graph no longer holds, instead of stamping the current version beside it', async () => {
		const html =
			'<html><head><script type="module" src="/assets/vendors/moved.00000000.js"></script></head></html>';

		await expect(
			injectDevClientRuntimes(new Response(html), {
				resolveRuntimes,
				currentVersion,
				isVendorOutput: (pathname) => pathname === '/assets/vendors/hmr.js',
				isRetiredVendorOutput: (pathname) => pathname === '/assets/vendors/moved.00000000.js',
			}),
		).rejects.toBeInstanceOf(RetiredVendorUrlError);
	});
});
